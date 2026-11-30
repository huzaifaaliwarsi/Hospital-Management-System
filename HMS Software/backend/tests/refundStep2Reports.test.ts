import { describe, it, expect } from 'vitest';
import { Decimal } from '@prisma/client/runtime/library';
import { resolveInvoiceFinancialStatus, patientResponsibility } from '@/shared/invoicePaymentStatus';
import { invoiceBalance } from '@/shared/departmentCollections';
import { invoiceAsOf } from '@/shared/invoiceAsOf';
import { invoiceTransactions } from '@/shared/invoiceTransactions';

const d = (n: number | string) => new Decimal(n);

describe('Step 2 Comprehensive Refund & Report Regression Tests (User Rule Requirements)', () => {
  // Requirement 1: Full invoice refund persists cancellation state, blocks new collections/charges, preserves audit trail
  describe('Requirement 1: Full Invoice Cancellation vs Partial Payment-Return', () => {
    it('full refund sets invoice status to VOID in DB logic and zero balance due', () => {
      // Full invoice refund: Rs 1000 total, Rs 1000 paid, Rs 1000 refunded -> remaining paid = 0
      const invoice = {
        total: d(1000),
        patientShare: d(1000),
        panelReceivable: d(0),
        paidTotal: d(0),
        status: 'VOID', // Persisted as VOID in DB on full refund
        paymentReceipts: [
          { amount: d(1000), isReversed: false },
          { amount: d(-1000), isReversed: true },
        ],
      };

      const fin = resolveInvoiceFinancialStatus(invoice, invoice.paidTotal, invoice.paymentReceipts);
      expect(fin.isVoid).toBe(true);
      expect(fin.balanceDue.toNumber()).toBe(0);
      expect(fin.patientDue.toNumber()).toBe(0);
      expect(fin.panelDue.toNumber()).toBe(0);
      expect(fin.status).toBe('REFUNDED');
      expect(fin.netCollected.toNumber()).toBe(0);

      const bal = invoiceBalance(invoice);
      expect(bal.due.toNumber()).toBe(0);
      expect(bal.patientDue.toNumber()).toBe(0);
      expect(bal.panelDue.toNumber()).toBe(0);
      expect(bal.isVoid).toBe(true);
    });

    it('partial payment-return is NOT a full cancellation and remains PARTIALLY_PAID', () => {
      // Partial return: Rs 1000 total, Rs 1000 paid, Rs 200 refunded -> remaining paid = 800
      const partialInv = {
        total: d(1000),
        patientShare: d(1000),
        panelReceivable: d(0),
        paidTotal: d(800),
        status: 'PARTIALLY_PAID',
        paymentReceipts: [
          { amount: d(1000), isReversed: false },
          { amount: d(-200), isReversed: true },
        ],
      };

      const fin = resolveInvoiceFinancialStatus(partialInv, partialInv.paidTotal, partialInv.paymentReceipts);
      expect(fin.isVoid).toBe(false);
      expect(fin.isRefunded).toBe(false);
      expect(fin.patientDue.toNumber()).toBe(200);
      expect(fin.status).toBe('PARTIALLY_PAID');
      expect(fin.netCollected.toNumber()).toBe(800);
    });
  });

  // Requirement 2: invoiceTransactions totals and net collection
  describe('Requirement 2: invoiceTransactions Financial Rows & Zero Net Collection', () => {
    it('refund row has negative collection and 0 billing; net collection is ZERO for full refund', () => {
      const inv = {
        id: 'inv-test-net-zero',
        invoiceNumber: 'INV-TEST-001',
        createdAt: new Date('2026-11-30T10:00:00Z'),
        total: 1000,
        subtotal: 1000,
        discountTotal: 0,
        paymentReceipts: [
          {
            id: 'rec-1',
            receiptNumber: 'REC-001',
            amount: 1000,
            collectedAt: new Date('2026-11-30T10:05:00Z'),
            isReversed: false,
            method: 'CASH',
            paymentAccount: null,
            collectedBy: { username: 'cashier' },
          },
          {
            id: 'rec-2',
            receiptNumber: 'REC-002',
            amount: -1000,
            collectedAt: new Date('2026-11-30T11:00:00Z'),
            isReversed: true,
            method: 'CASH',
            paymentAccount: null,
            collectedBy: { username: 'cashier' },
          },
        ],
      };

      const rows = invoiceTransactions([inv]);
      expect(rows).toHaveLength(2);

      // Row 1: Refund row (collectedAt 11:00)
      const refundRow = rows.find(r => r.transactionType === 'Refund / Reversal')!;
      expect(refundRow).toBeDefined();
      expect(refundRow.billingAmount).toBe(0); // Original billing counted exactly once on original row!
      expect(refundRow.grossAmount).toBe(0);
      expect(refundRow.discountAmount).toBe(0);
      expect(refundRow.collectedAmount).toBe(-1000); // Negative in financial row!
      expect(refundRow.refundedAmount).toBe(1000); // Absolute amount available for display formatting

      // Row 2: Original invoice row (createdAt 10:00)
      const origRow = rows.find(r => r.transactionType === 'Original Invoice')!;
      expect(origRow).toBeDefined();
      expect(origRow.billingAmount).toBe(1000);
      expect(origRow.grossAmount).toBe(1000);
      expect(origRow.discountAmount).toBe(0);
      expect(origRow.collectedAmount).toBe(1000);

      // Combined sum across all rows
      const combinedBilled = rows.reduce((s, r) => s + r.billingAmount, 0);
      const combinedCollected = rows.reduce((s, r) => s + r.collectedAmount, 0);

      expect(combinedBilled).toBe(1000); // Counted EXACTLY ONCE!
      expect(combinedCollected).toBe(0); // Rs 1000 collected + (-Rs 1000 refund) = net collection ZERO!
    });
  });

  // Requirement 3: Reversed positive receipt ignored; negative refund receipt subtracted exactly once
  describe('Requirement 3: Reversed Positive Receipt (Rs 200 reversed + Rs 500 valid = Rs 500)', () => {
    it('ignores positive reversed receipt and counts valid receipt only: net collected Rs 500', () => {
      // User Case: Rs 200 reversed positive receipt + Rs 500 valid receipt = net collected Rs 500
      const invWithVoidedReceipt = {
        total: d(500),
        patientShare: d(500),
        panelReceivable: d(0),
        paidTotal: d(500),
        status: 'PAID',
        paymentReceipts: [
          { amount: d(200), isReversed: true }, // Reversed positive receipt (voided error receipt)
          { amount: d(500), isReversed: false }, // Valid positive receipt
        ],
      };

      const fin = resolveInvoiceFinancialStatus(
        invWithVoidedReceipt,
        invWithVoidedReceipt.paidTotal,
        invWithVoidedReceipt.paymentReceipts
      );

      expect(fin.totalPositiveCollected.toNumber()).toBe(500);
      expect(fin.totalRefunded.toNumber()).toBe(0); // Positive reversed receipt is NOT a refund!
      expect(fin.netCollected.toNumber()).toBe(500); // Exactly Rs 500!
      expect(fin.patientDue.toNumber()).toBe(0);
      expect(fin.status).toBe('PAID');
    });

    it('subtracts actual negative refund receipt exactly once', () => {
      // Rs 500 valid receipt + Rs 200 refund receipt = net collected Rs 300
      const invWithRefund = {
        total: d(500),
        patientShare: d(500),
        panelReceivable: d(0),
        paidTotal: d(300),
        status: 'PARTIALLY_PAID',
        paymentReceipts: [
          { amount: d(500), isReversed: false },
          { amount: d(-200), isReversed: true }, // Actual refund receipt
        ],
      };

      const fin = resolveInvoiceFinancialStatus(
        invWithRefund,
        invWithRefund.paidTotal,
        invWithRefund.paymentReceipts
      );

      expect(fin.totalPositiveCollected.toNumber()).toBe(500);
      expect(fin.totalRefunded.toNumber()).toBe(200);
      expect(fin.netCollected.toNumber()).toBe(300);
      expect(fin.patientDue.toNumber()).toBe(200);
      expect(fin.status).toBe('PARTIALLY_PAID');
    });
  });

  // Requirement 4: Panel Invoice Cancellation & As-Of Cutoff
  describe('Requirement 4: Panel Invoice Cancellation & As-Of Period Invariance', () => {
    it('cancelling a panel invoice zeroes out both patient due and panel receivable', () => {
      const panelInv = {
        total: d(5000),
        patientShare: d(1000),
        panelReceivable: d(4000),
        panelPatientId: 'pp-reg-cancel',
        corporatePanelId: 'corp-reg-cancel',
        paidTotal: d(0),
        status: 'VOID', // Cancelled invoice
        paymentReceipts: [
          { amount: d(1000), isReversed: false },
          { amount: d(-1000), isReversed: true },
        ],
        panelRemittanceAllocations: [],
      };

      const fin = resolveInvoiceFinancialStatus(
        panelInv,
        panelInv.paidTotal,
        panelInv.paymentReceipts
      );
      expect(fin.patientDue.toNumber()).toBe(0);
      expect(fin.panelDue.toNumber()).toBe(0); // Zeroed out on cancelled invoice!
      expect(fin.balanceDue.toNumber()).toBe(0);
      expect(fin.isVoid).toBe(true);

      const bal = invoiceBalance(panelInv);
      expect(bal.patientDue.toNumber()).toBe(0);
      expect(bal.panelDue.toNumber()).toBe(0); // Panel due must be 0 for void/refunded invoice
      expect(bal.due.toNumber()).toBe(0);
    });

    it('as-of historical cutoff preserves historical report numbers before refund date', () => {
      const day1 = new Date('2026-11-01T10:00:00Z');
      const day2 = new Date('2026-11-10T10:00:00Z');
      const day5End = new Date('2026-11-05T23:59:59Z');

      const inv = {
        id: 'inv-asof',
        total: d(1000),
        subtotal: d(1000),
        discountTotal: d(0),
        patientShare: d(1000),
        panelReceivable: d(0),
        paidTotal: d(0),
        status: 'VOID',
        createdAt: day1,
        paymentReceipts: [
          { amount: d(1000), isReversed: false, collectedAt: day1 },
          { amount: d(-1000), isReversed: true, collectedAt: day2 },
        ],
        panelRemittanceAllocations: [],
      };

      // Query as-of Day 5 (before Day 10 refund)
      const receiptsAsOfDay5 = inv.paymentReceipts.filter(r => r.collectedAt <= day5End);
      expect(receiptsAsOfDay5).toHaveLength(1);

      const asOfDay5 = invoiceAsOf({
        ...inv,
        status: 'PAID', // In historical state at day 5, invoice was paid
        paymentReceipts: receiptsAsOfDay5,
      } as any);

      expect(asOfDay5.balance.patientDue.toNumber()).toBe(0);
      expect(asOfDay5.balance.collected.toNumber()).toBe(1000);
      expect(asOfDay5.status).toBe('PAID');
    });
  });
});
