import { Decimal } from '@prisma/client/runtime/library';

export function invoicePaymentStatus(total: Decimal, paidTotal: Decimal) {
  return paidTotal.greaterThanOrEqualTo(total) ? 'PAID' as const
    : paidTotal.greaterThan(0) ? 'PARTIALLY_PAID' as const : 'UNPAID' as const;
}

interface PayerSplit {
  panelPatientId?: string | null;
  total: Decimal;
  patientShare: Decimal;
  panelReceivable: Decimal;
}

/**
 * What the PATIENT owes on an invoice. `paidTotal` only ever holds patient
 * cash — a company's share is realized separately through panel remittances —
 * so for a correctly split panel invoice the patient's responsibility is the
 * patient share, not the full total. Self-pay (and any legacy panel invoice
 * whose split doesn't reconcile to its total) falls back to the full total.
 */
export function patientResponsibility(inv: PayerSplit): Decimal {
  if (inv.panelPatientId && inv.patientShare.plus(inv.panelReceivable).equals(inv.total)) {
    return inv.patientShare;
  }
  return inv.total;
}

/** Invoice status from the patient's side (Paid / Partially Paid / Unpaid). */
export function patientPaymentStatus(inv: PayerSplit, paidTotal: Decimal) {
  return invoicePaymentStatus(patientResponsibility(inv), paidTotal);
}

/** Balance due from the patient on an invoice (Decimal >= 0). */
export function patientBalanceDue(inv: PayerSplit, paidTotal: Decimal): Decimal {
  const resp = patientResponsibility(inv);
  const diff = resp.minus(paidTotal);
  return diff.greaterThan(0) ? diff : new Decimal(0);
}

/**
 * Resolves the true financial status and balance due of an invoice,
 * taking into account any full or partial refunds / reversals.
 */
export function resolveInvoiceFinancialStatus(
  inv: PayerSplit & { status?: string },
  paidTotal: Decimal,
  paymentReceipts?: Array<{ amount: unknown; isReversed?: boolean }>
) {
  const receipts = paymentReceipts || [];
  const refundReceipts = receipts.filter((r) => r.isReversed || Number(r.amount) < 0);
  const positiveReceipts = receipts.filter((r) => !r.isReversed && Number(r.amount) > 0);

  const totalRefunded = refundReceipts.reduce(
    (sum, r) => sum.plus(new Decimal(r.amount as any).abs()),
    new Decimal(0)
  );
  const totalCollected = positiveReceipts.reduce(
    (sum, r) => sum.plus(new Decimal(r.amount as any)),
    new Decimal(0)
  );

  const isFullyRefunded =
    (totalRefunded.gt(0) && (totalRefunded.gte(totalCollected) || totalRefunded.gte(inv.total))) ||
    (inv.status === 'VOID' && totalRefunded.gt(0));

  if (isFullyRefunded) {
    return {
      status: 'REFUNDED' as const,
      balanceDue: new Decimal(0),
      isRefunded: true,
      totalRefunded,
    };
  }

  if (inv.status === 'VOID') {
    return {
      status: 'VOID' as const,
      balanceDue: new Decimal(0),
      isRefunded: false,
      totalRefunded,
    };
  }

  if (totalRefunded.gt(0)) {
    const effectiveTotal = Decimal.max(0, inv.total.minus(totalRefunded));
    const effectivePaid = Decimal.max(0, paidTotal);
    const balanceDue = Decimal.max(0, effectiveTotal.minus(effectivePaid));
    const status = patientPaymentStatus(
      {
        ...inv,
        total: effectiveTotal,
        patientShare: Decimal.min(inv.patientShare, effectiveTotal),
      },
      effectivePaid
    );
    return {
      status,
      balanceDue,
      isRefunded: false,
      totalRefunded,
    };
  }

  return {
    status: patientPaymentStatus(inv, paidTotal),
    balanceDue: patientBalanceDue(inv, paidTotal),
    isRefunded: false,
    totalRefunded: new Decimal(0),
  };
}


