import { describe, it, expect } from 'vitest';
import { Decimal } from '@prisma/client/runtime/library';
import { resolveInvoiceFinancialStatus, patientResponsibility } from '@/shared/invoicePaymentStatus';
import { invoiceBalance } from '@/shared/departmentCollections';
import { invoiceAsOf } from '@/shared/invoiceAsOf';

const d = (n: number | string) => new Decimal(n);

describe('Authoritative Refund & Invoice Balance Calculations (Step 1)', () => {
  describe('Case 1: Rs 1000 paid, Rs 200 refund (Payment Refund without charge cancellation)', () => {
    const inv = {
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

    it('calculates list financial status with patient due = Rs 200 and status PARTIALLY_PAID', () => {
      const fin = resolveInvoiceFinancialStatus(inv, inv.paidTotal, inv.paymentReceipts);
      expect(fin.balanceDue.toNumber()).toBe(200);
      expect(fin.patientDue.toNumber()).toBe(200);
      expect(fin.panelDue.toNumber()).toBe(0);
      expect(fin.status).toBe('PARTIALLY_PAID');
      expect(fin.isRefunded).toBe(false);
      expect(fin.netCollected.toNumber()).toBe(800);
    });

    it('calculates report invoiceBalance with patient due = Rs 200 (matching list view)', () => {
      const bal = invoiceBalance(inv);
      expect(bal.patientDue.toNumber()).toBe(200);
      expect(bal.panelDue.toNumber()).toBe(0);
      expect(bal.due.toNumber()).toBe(200);
      expect(bal.collected.toNumber()).toBe(800);
    });

    it('calculates invoiceAsOf with balance due = Rs 200 and status PARTIALLY_PAID', () => {
      const asOf = invoiceAsOf(inv as any);
      expect(asOf.balance.patientDue.toNumber()).toBe(200);
      expect(asOf.balance.due.toNumber()).toBe(200);
      expect(asOf.status).toBe('PARTIALLY_PAID');
    });
  });

  describe('Case 2: Total Rs 1000, patient Rs 200, panel Rs 800, paid Rs 200, refund Rs 50', () => {
    const panelInv = {
      total: d(1000),
      patientShare: d(200),
      panelReceivable: d(800),
      panelPatientId: 'pp-case2',
      corporatePanelId: 'corp-panel-1',
      paidTotal: d(150),
      status: 'PARTIALLY_PAID',
      paymentReceipts: [
        { amount: d(200), isReversed: false },
        { amount: d(-50), isReversed: true },
      ],
      panelRemittanceAllocations: [],
    };

    it('calculates patient responsibility strictly as patientShare (Rs 200), excluding panel receivables', () => {
      expect(patientResponsibility(panelInv).toNumber()).toBe(200);
    });

    it('calculates list financial status with patient due = Rs 50 (NOT Rs 800!)', () => {
      const fin = resolveInvoiceFinancialStatus(panelInv, panelInv.paidTotal, panelInv.paymentReceipts);
      expect(fin.balanceDue.toNumber()).toBe(50);
      expect(fin.patientDue.toNumber()).toBe(50);
      expect(fin.panelDue.toNumber()).toBe(800);
      expect(fin.status).toBe('PARTIALLY_PAID');
    });

    it('calculates report invoiceBalance with patient due = Rs 50 and panel due = Rs 800', () => {
      const bal = invoiceBalance(panelInv);
      expect(bal.patientDue.toNumber()).toBe(50);
      expect(bal.panelDue.toNumber()).toBe(800);
      expect(bal.due.toNumber()).toBe(850);
      expect(bal.collected.toNumber()).toBe(150);
    });
  });

  describe('Case 3: Old Full Refund (Total Rs 1000, paid Rs 1000, refunded Rs 1000, DB status UNPAID)', () => {
    const oldRefundInv = {
      total: d(1000),
      patientShare: d(1000),
      panelReceivable: d(0),
      paidTotal: d(0),
      status: 'UNPAID', // Historical record had status UNPAID
      paymentReceipts: [
        { amount: d(1000), isReversed: false },
        { amount: d(-1000), isReversed: true },
      ],
    };

    it('recognizes 100% full refund in list view: balanceDue = 0 and status REFUNDED', () => {
      const fin = resolveInvoiceFinancialStatus(oldRefundInv, oldRefundInv.paidTotal, oldRefundInv.paymentReceipts);
      expect(fin.balanceDue.toNumber()).toBe(0);
      expect(fin.patientDue.toNumber()).toBe(0);
      expect(fin.status).toBe('REFUNDED');
      expect(fin.isRefunded).toBe(true);
    });

    it('recognizes 100% full refund in reports: invoiceBalance patientDue = 0 (NOT Rs 1000!)', () => {
      const bal = invoiceBalance(oldRefundInv);
      expect(bal.patientDue.toNumber()).toBe(0);
      expect(bal.due.toNumber()).toBe(0);
      expect(bal.isRefunded).toBe(true);
      expect(bal.status).toBe('REFUNDED');
    });

    it('recognizes 100% full refund in invoiceAsOf: balance due = 0 and status REFUNDED', () => {
      const asOf = invoiceAsOf(oldRefundInv as any);
      expect(asOf.balance.patientDue.toNumber()).toBe(0);
      expect(asOf.balance.due.toNumber()).toBe(0);
      expect(asOf.status).toBe('REFUNDED');
    });
  });

  describe('Voided / Cancelled Invoices', () => {
    it('sets balanceDue = 0 for voided invoice without refund', () => {
      const voidInv = {
        total: d(1000),
        patientShare: d(1000),
        panelReceivable: d(0),
        paidTotal: d(0),
        status: 'VOID',
      };
      const fin = resolveInvoiceFinancialStatus(voidInv, voidInv.paidTotal);
      expect(fin.balanceDue.toNumber()).toBe(0);
      expect(fin.status).toBe('VOID');

      const bal = invoiceBalance(voidInv);
      expect(bal.patientDue.toNumber()).toBe(0);
      expect(bal.due.toNumber()).toBe(0);
      expect(bal.isVoid).toBe(true);
    });

    it('sets status = REFUNDED and balanceDue = 0 for voided invoice with refund', () => {
      const voidRefundInv = {
        total: d(1000),
        patientShare: d(1000),
        panelReceivable: d(0),
        paidTotal: d(0),
        status: 'VOID',
        paymentReceipts: [
          { amount: d(1000), isReversed: false },
          { amount: d(-1000), isReversed: true },
        ],
      };
      const fin = resolveInvoiceFinancialStatus(voidRefundInv, voidRefundInv.paidTotal, voidRefundInv.paymentReceipts);
      expect(fin.balanceDue.toNumber()).toBe(0);
      expect(fin.status).toBe('REFUNDED');
      expect(fin.isRefunded).toBe(true);
    });
  });
});
