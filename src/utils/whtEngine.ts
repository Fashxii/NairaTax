/**
 * whtEngine.ts — Nigerian Withholding Tax (WHT) Calculation Engine
 *
 * Implements:
 *  - WHT rate schedules for companies and individuals
 *  - Credit note generation and tracking
 *  - WHT liability calculation by payment type
 *  - Small-business reliefs (payer threshold and small-company payees),
 *    driven by the tax-year config (₦2m/month to 2026, ₦8m/month from 2027)
 *
 * References:
 *  - Deduction of Tax at Source (Withholding) Regulations 2024 and 2026
 *  - FIRS / NRS WHT Schedule — Income Tax (Rates, etc.) Order
 */

// ─── WHT Rate Schedule ───────────────────────────────────────────────────────

import { getTaxYearConfig } from '../nrs/taxYearConfig';
import { koboToNaira } from '../nrs/money';

export interface WHTRateEntry {
  id: string;
  paymentType: string;
  description: string;
  companyRate: number;
  individualRate: number;
}

export const WHT_RATE_SCHEDULE: WHTRateEntry[] = [
  {
    id: 'dividends',
    paymentType: 'Dividends',
    description: 'Dividend payments to shareholders',
    companyRate: 0.10,
    individualRate: 0.10,
  },
  {
    id: 'interest',
    paymentType: 'Interest',
    description: 'Interest payments on loans, deposits, and bonds',
    companyRate: 0.10,
    individualRate: 0.10,
  },
  {
    id: 'rent',
    paymentType: 'Rent',
    description: 'Rent payments for property (land and buildings)',
    companyRate: 0.10,
    individualRate: 0.10,
  },
  {
    id: 'royalties',
    paymentType: 'Royalties',
    description: 'Royalty payments for intellectual property',
    companyRate: 0.10,
    individualRate: 0.10,
  },
  {
    id: 'professional-fees',
    paymentType: 'Professional / Consultancy Fees',
    description: 'Payments for professional, management, and consulting services',
    companyRate: 0.10,
    individualRate: 0.05,
  },
  {
    id: 'technical-fees',
    paymentType: 'Technical Service Fees',
    description: 'Technical and management service fees',
    companyRate: 0.10,
    individualRate: 0.05,
  },
  {
    id: 'commission',
    paymentType: 'Commission',
    description: 'Commission payments to agents and intermediaries',
    companyRate: 0.10,
    individualRate: 0.05,
  },
  {
    id: 'construction',
    paymentType: 'Construction / Building',
    description: 'Payments for construction, building, and related services',
    companyRate: 0.025,
    individualRate: 0.025,
  },
  {
    id: 'supply',
    paymentType: 'Supply of Goods',
    description: 'Payments for supply of goods and equipment',
    companyRate: 0.05,
    individualRate: 0.05,
  },
  {
    id: 'director-fees',
    paymentType: 'Directors\' Fees',
    description: 'Fees paid to company directors',
    companyRate: 0.10,
    individualRate: 0.10,
  },
];

// ─── WHT Transaction Types ──────────────────────────────────────────────────

export interface WHTTransaction {
  id: string;
  date: string;
  payeeType: 'company' | 'individual';
  payeeName: string;
  payeeTIN?: string;
  paymentType: string;
  grossAmount: number;
  whtRate: number;
  whtAmount: number;
  netPayment: number;
  creditNoteRef?: string;
  status: 'pending' | 'remitted' | 'credited' | 'exempt';
  /** Why no WHT was deducted (small-business reliefs). */
  exemptionReason?: string;
}

export interface WHTSummary {
  totalGrossPayments: number;
  totalWHTDeducted: number;
  totalNetPayments: number;
  byPaymentType: {
    paymentType: string;
    count: number;
    grossTotal: number;
    whtTotal: number;
  }[];
  pendingRemittance: number;
  remittedTotal: number;
}

// ─── WHT Calculation ─────────────────────────────────────────────────────────

/**
 * Get the applicable WHT rate for a given payment type and payee classification.
 */
export function getWHTRate(
  paymentTypeId: string,
  payeeType: 'company' | 'individual'
): number {
  const entry = WHT_RATE_SCHEDULE.find(r => r.id === paymentTypeId);
  if (!entry) return 0;
  return payeeType === 'company' ? entry.companyRate : entry.individualRate;
}

/** Facts used to test the small-business WHT reliefs. */
export interface WHTContext {
  /** Payment date (YYYY-MM-DD); selects the tax-year rules. Defaults to today. */
  date?: string;
  /** The payer is a small company. */
  payerIsSmallCompany?: boolean;
  /** The payee has a valid Tax Identification Number. */
  payeeHasTIN?: boolean;
  /** The payee is a company that has self-declared small-company status. */
  payeeIsSmallCompany?: boolean;
  /** Gross already paid to this payee earlier in the same month. */
  payeeMonthToDateGross?: number;
}

export interface WHTCalculation {
  whtRate: number;
  whtAmount: number;
  netPayment: number;
  exempt: boolean;
  exemptionReason?: string;
}

function formatNairaShort(naira: number): string {
  return `₦${(naira / 1_000_000).toLocaleString('en-NG', { maximumFractionDigits: 1 })}m`;
}

/**
 * Small-business reliefs from the Deduction of Tax at Source (Withholding)
 * Regulations, using the thresholds configured for the payment's tax year.
 */
export function whtExemption(
  grossAmount: number,
  payeeType: 'company' | 'individual',
  ctx: WHTContext = {},
): string | undefined {
  const year = Number((ctx.date ?? new Date().toISOString()).slice(0, 4)) || new Date().getFullYear();
  const cfg = getTaxYearConfig(year);
  if (cfg.whtSmallPayeeExempt && payeeType === 'company' && ctx.payeeIsSmallCompany && ctx.payeeHasTIN) {
    return 'Payee is a self-declared small company with a valid TIN — exempt from WHT.';
  }
  const limitKobo = cfg.whtSmallBusinessMonthlyThresholdKobo;
  if (limitKobo !== undefined && ctx.payerIsSmallCompany && ctx.payeeHasTIN) {
    const limit = koboToNaira(limitKobo);
    const monthTotal = (ctx.payeeMonthToDateGross ?? 0) + grossAmount;
    if (monthTotal <= limit) {
      return `Small-business payer: supplier has a TIN and this month's total (${formatNairaShort(monthTotal)}) is within the ${formatNairaShort(limit)} limit — no WHT deducted.`;
    }
  }
  return undefined;
}

/**
 * Calculate WHT on a single payment, applying small-business reliefs when
 * `ctx` is supplied.
 */
export function calculateWHT(
  grossAmount: number,
  paymentTypeId: string,
  payeeType: 'company' | 'individual',
  ctx?: WHTContext,
): WHTCalculation {
  const rate = getWHTRate(paymentTypeId, payeeType);
  const exemptionReason = ctx ? whtExemption(grossAmount, payeeType, ctx) : undefined;
  if (exemptionReason) {
    return { whtRate: 0, whtAmount: 0, netPayment: grossAmount, exempt: true, exemptionReason };
  }
  const whtAmount = Math.round(grossAmount * rate);
  const netPayment = grossAmount - whtAmount;
  return { whtRate: rate, whtAmount, netPayment, exempt: false };
}

/**
 * Generate a WHT credit note reference.
 */
export function generateCreditNoteRef(): string {
  const year = new Date().getFullYear();
  const seq = Math.floor(100000 + Math.random() * 900000);
  return `WHT-CR-${year}-${seq}`;
}

/**
 * Compute a WHT summary from a list of transactions.
 */
export function computeWHTSummary(transactions: WHTTransaction[]): WHTSummary {
  const totalGrossPayments = transactions.reduce((s, t) => s + t.grossAmount, 0);
  const totalWHTDeducted = transactions.reduce((s, t) => s + t.whtAmount, 0);
  const totalNetPayments = transactions.reduce((s, t) => s + t.netPayment, 0);

  // Group by payment type
  const typeMap = new Map<string, { count: number; grossTotal: number; whtTotal: number }>();
  for (const t of transactions) {
    const existing = typeMap.get(t.paymentType) || { count: 0, grossTotal: 0, whtTotal: 0 };
    existing.count++;
    existing.grossTotal += t.grossAmount;
    existing.whtTotal += t.whtAmount;
    typeMap.set(t.paymentType, existing);
  }

  const byPaymentType = Array.from(typeMap.entries()).map(([paymentType, data]) => ({
    paymentType,
    ...data,
  }));

  const pendingRemittance = transactions
    .filter(t => t.status === 'pending')
    .reduce((s, t) => s + t.whtAmount, 0);

  const remittedTotal = transactions
    .filter(t => t.status === 'remitted')
    .reduce((s, t) => s + t.whtAmount, 0);

  return {
    totalGrossPayments,
    totalWHTDeducted,
    totalNetPayments,
    byPaymentType,
    pendingRemittance,
    remittedTotal,
  };
}
