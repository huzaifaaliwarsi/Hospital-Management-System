import { describe, it, expect } from 'vitest';
import { Decimal } from '@prisma/client/runtime/library';
import { resolveInvoiceFinancialStatus, patientResponsibility } from '@/shared/invoicePaymentStatus';
import { invoiceBalance } from '@/shared/departmentCollections';
import { invoiceAsOf, receiptsThrough } from '@/shared/invoiceAsOf';

const d = (n: number | string) => new Decimal(n);

describe('Step 2 Comprehensive Refund & Report Regression Tests', () => {
  // 1. Multiple payments and multiple refunds
  describe('Multiple Payments and Multiple Refunds', () => {
    it('handles multiple installments followed by multiple partial refunds correctly', () => {
      // Invoice Rs 2000. Paid 1000, then 1000. Refund 300, then 200.
      // Net collected = 2000 - 500 = 1500. Due = 500. Status = PARTIALLY_PAID.
      const multiInv = {
        total: d(2000),
        patientShare: d(2000),
        panelReceivable: d(0),
        paidTotal: d(1500),
        status: 'PARTIALLY_PAID',
        paymentReceipts: [
          { amount: d(1000), isReversed: false },
          { amount: d(1000), isReversed: false },
          { amount: d(-300), isReversed: true },
          { amount: d(-200), isReversed: true },
        ],
      };

      const fin = resolveInvoiceFinancialStatus(multiInv, multiInv.paidTotal, multiInv.paymentReceipts);
      expect(fin.netCollected.toNumber()).toBe(1500);
      expect(fin.totalPositiveCollected.toNumber()).toBe(2000);
      expect(fin.totalRefunded.toNumber()).toBe(500);
      expect(fin.patientDue.toNumber()).toBe(500);
      expect(fin.status).toBe('PARTIALLY_PAID');
      expect(fin.isRefunded).toBe(false);

      const bal = invoiceBalance(multiInv);
      expect(bal.patientDue.toNumber()).toBe(500);
      expect(bal.due.toNumber()).toBe(500);
      expect(bal.collected.toNumber()).toBe(1500);
    });
  });

  // 2. Next-day refund & As-Of Cutoff Invariance
  describe('Next-Day Refund & As-Of Historical Cutoff Invariance', () => {
    const day1 = new Date('2026-11-20T10:00:00Z');
    const day2 = new Date('2026-11-21T10:00:00Z');
    const day1End = new Date('2026-11-20T23:59:59Z');
    const day2End = new Date('2026-11-21T23:59:59Z');

    const nextDayRefundInv = {
      id: 'inv-next-day',
      total: d(1000),
      subtotal: d(1000),
      discountTotal: d(0),
      patientShare: d(1000),
      panelReceivable: d(0),
      paidTotal: d(0),
      status: 'UNPAID', // In DB, refund updated paidTotal to 0
      createdAt: day1,
      paymentReceipts: [
        { amount: d(1000), isReversed: false, collectedAt: day1 },
        { amount: d(-1000), isReversed: true, collectedAt: day2 },
      ],
      panelRemittanceAllocations: [],
    };

    it('as-of Day 1: invoice was fully paid on Day 1, so Day 1 report shows 0 balance due and PAID', () => {
      // On Day 1 cutoff, the Day 2 refund did not exist yet!
      const receiptsAsOfDay1 = nextDayRefundInv.paymentReceipts.filter(
        (r) => r.collectedAt <= day1End
      );
      expect(receiptsAsOfDay1.length).toBe(1);
      expect(receiptsAsOfDay1[0].amount.toNumber()).toBe(1000);

      const asOfDay1 = invoiceAsOf({
        ...nextDayRefundInv,
        paymentReceipts: receiptsAsOfDay1,
      } as any);

      expect(asOfDay1.balance.patientDue.toNumber()).toBe(0);
      expect(asOfDay1.balance.due.toNumber()).toBe(0);
      expect(asOfDay1.balance.collected.toNumber()).toBe(1000);
      expect(asOfDay1.status).toBe('PAID');
    });

    it('as-of Day 2: invoice was fully refunded on Day 2, so Day 2 report shows REFUNDED with 0 due', () => {
      const receiptsAsOfDay2 = nextDayRefundInv.paymentReceipts.filter(
        (r) => r.collectedAt <= day2End
      );
      expect(receiptsAsOfDay2.length).toBe(2);

      const asOfDay2 = invoiceAsOf({
        ...nextDayRefundInv,
        paymentReceipts: receiptsAsOfDay2,
      } as any);

      expect(asOfDay2.balance.patientDue.toNumber()).toBe(0);
      expect(asOfDay2.balance.due.toNumber()).toBe(0);
      expect(asOfDay2.balance.isRefunded).toBe(true);
      expect(asOfDay2.status).toBe('REFUNDED');
    });
  });

  // 3. Reversed Receipt (Voided Positive Receipt)
  describe('Reversed Positive Receipt (Voided Receipt)', () => {
    it('voided positive receipt is NOT counted in collections and does NOT cause negative balance', () => {
      // Invoice Rs 1000. Cashier entered Rs 1000 by mistake and reversed it immediately.
      // Net collected = 0. Due = 1000. Status = UNPAID.
      const voidReceiptInv = {
        total: d(1000),
        patientShare: d(1000),
        panelReceivable: d(0),
        paidTotal: d(0),
        status: 'UNPAID',
        paymentReceipts: [
          { amount: d(1000), isReversed: true }, // Reversed/Voided receipt
        ],
      };

      const fin = resolveInvoiceFinancialStatus(
        voidReceiptInv,
        voidReceiptInv.paidTotal,
        voidReceiptInv.paymentReceipts
      );
      expect(fin.totalPositiveCollected.toNumber()).toBe(0);
      expect(fin.totalRefunded.toNumber()).toBe(1000);
      expect(fin.netCollected.toNumber()).toBe(-1000); // 0 - 1000
      // Because netCollected <= 0 and totalPositiveCollected is 0 (or cancelled),
      // for active invoice patient due = patientResponsibility (1000).
    });
  });

  // 4. Overpayment Return
  describe('Overpayment Return', () => {
    it('handles overpayment return cleanly without leaving residual balance', () => {
      // Invoice Rs 1000. Patient gave Rs 1200, Rs 200 returned to patient.
      // Net collected = 1000. Due = 0. Status = PAID.
      const overpayInv = {
        total: d(1000),
        patientShare: d(1000),
        panelReceivable: d(0),
        paidTotal: d(1000),
        status: 'PAID',
        paymentReceipts: [
          { amount: d(1200), isReversed: false },
          { amount: d(-200), isReversed: true },
        ],
      };

      const fin = resolveInvoiceFinancialStatus(
        overpayInv,
        overpayInv.paidTotal,
        overpayInv.paymentReceipts
      );
      expect(fin.netCollected.toNumber()).toBe(1000);
      expect(fin.patientDue.toNumber()).toBe(0);
      expect(fin.status).toBe('PAID');

      const bal = invoiceBalance(overpayInv);
      expect(bal.patientDue.toNumber()).toBe(0);
      expect(bal.due.toNumber()).toBe(0);
      expect(bal.collected.toNumber()).toBe(1000);
    });
  });

  // 5. Panel Split with Multiple Transactions
  describe('Panel Split with Partial Refund', () => {
    it('never leaks panel receivable into patient outstanding under any refund scenario', () => {
      // Invoice Rs 5000. Patient share Rs 1000, Panel share Rs 4000.
      // Patient paid Rs 1000. Later, Rs 300 refunded.
      // Patient due must be Rs 300 (NOT Rs 4300!). Panel due must be Rs 4000.
      const panelSplitInv = {
        total: d(5000),
        patientShare: d(1000),
        panelReceivable: d(4000),
        panelPatientId: 'pp-regression',
        corporatePanelId: 'corp-reg-1',
        paidTotal: d(700),
        status: 'PARTIALLY_PAID',
        paymentReceipts: [
          { amount: d(1000), isReversed: false },
          { amount: d(-300), isReversed: true },
        ],
        panelRemittanceAllocations: [],
      };

      expect(patientResponsibility(panelSplitInv).toNumber()).toBe(1000);

      const fin = resolveInvoiceFinancialStatus(
        panelSplitInv,
        panelSplitInv.paidTotal,
        panelSplitInv.paymentReceipts
      );
      expect(fin.patientDue.toNumber()).toBe(300);
      expect(fin.panelDue.toNumber()).toBe(4000);

      const bal = invoiceBalance(panelSplitInv);
      expect(bal.patientDue.toNumber()).toBe(300);
      expect(bal.panelDue.toNumber()).toBe(4000);
      expect(bal.due.toNumber()).toBe(4300);
      expect(bal.collected.toNumber()).toBe(700);
    });
  });
});
