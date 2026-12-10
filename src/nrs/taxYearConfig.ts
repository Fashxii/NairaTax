/**
 * nrs/taxYearConfig.ts — Statutory figures per tax year.
 *
 * Thresholds change with legislation, so they live here (keyed by year) rather
 * than being hard-coded in the engines. Entries marked `verified: false` MUST be
 * confirmed by the tax adviser before the app presents them as authoritative;
 * the UI shows a warning banner while any figure in use is unverified.
 *
 * To update after adviser sign-off: edit the figures, set `verified: true`,
 * fill `verifiedBy` / `verifiedOn`, and run `npm test`.
 */

import { nairaToKobo } from './money';

export interface TaxYearConfig {
  year: number;
  /** Standard VAT rate in basis points (750 = 7.5%). */
  vatRateBps: number;
  /** Turnover above which a business must register for and charge VAT. */
  vatRegistrationThresholdKobo: number;
  /** Turnover at or below which a company is "small" (0% CIT). */
  smallCompanyTurnoverThresholdKobo: number;
  /** Fixed-asset ceiling for small-company status, if the law sets one. */
  smallCompanyFixedAssetsThresholdKobo?: number;
  /** Day of the following month a monthly VAT return is due. */
  vatReturnDueDay: number;
  /** Day of the following month WHT deducted must be remitted. */
  whtRemittanceDueDay: number;
  /** Receipts at or above this amount should carry documentary proof. */
  proofRequiredAboveKobo: number;
  /**
   * Small-business WHT relief: a small-company payer need not deduct WHT from a
   * supplier with a valid TIN while that supplier's total for the month stays at
   * or below this amount.
   */
  whtSmallBusinessMonthlyThresholdKobo?: number;
  /** Payments to a self-declared small company holding a valid TIN are exempt from WHT. */
  whtSmallPayeeExempt?: boolean;
  verified: boolean;
  verifiedBy?: string;
  verifiedOn?: string;
  legalBasis: string;
  notes: string[];
}

export const TAX_YEAR_CONFIGS: TaxYearConfig[] = [
  {
    year: 2025,
    vatRateBps: 750,
    vatRegistrationThresholdKobo: nairaToKobo(25_000_000),
    smallCompanyTurnoverThresholdKobo: nairaToKobo(25_000_000),
    vatReturnDueDay: 21,
    whtRemittanceDueDay: 21,
    proofRequiredAboveKobo: nairaToKobo(10_000),
    whtSmallBusinessMonthlyThresholdKobo: nairaToKobo(2_000_000),
    whtSmallPayeeExempt: false,
    verified: false,
    legalBasis: 'CITA (as amended by Finance Acts 2019–2023); VAT Act (as amended)',
    notes: [
      'Matches the thresholds already used by citEngine.ts (small company ≤ ₦25m).',
    ],
  },
  {
    year: 2026,
    vatRateBps: 750,
    // PENDING ADVISER CONFIRMATION — Nigeria Tax Act 2025 reforms.
    vatRegistrationThresholdKobo: nairaToKobo(100_000_000),
    smallCompanyTurnoverThresholdKobo: nairaToKobo(100_000_000),
    smallCompanyFixedAssetsThresholdKobo: nairaToKobo(250_000_000),
    vatReturnDueDay: 21,
    whtRemittanceDueDay: 21,
    proofRequiredAboveKobo: nairaToKobo(10_000),
    whtSmallBusinessMonthlyThresholdKobo: nairaToKobo(2_000_000),
    whtSmallPayeeExempt: false,
    verified: false,
    legalBasis: 'Nigeria Tax Act 2025; Nigeria Tax Administration Act 2025 (effective 1 Jan 2026)',
    notes: [
      'Small-company limits (≤ ₦100m turnover, ≤ ₦250m fixed assets) are as widely reported for NTA 2025 — confirm.',
      'VAT registration threshold assumed to align with the small-company limit — published commentary also cites ₦50m; confirm.',
      'Due days assume the 21st of the following month — confirm against NTAA 2025.',
      'CIT: 30% for non-small companies plus the 4% Development Levy; 0.5% turnover minimum tax repealed.',
    ],
  },
  {
    year: 2027,
    vatRateBps: 750,
    // PENDING ADVISER CONFIRMATION — NTA 2025 + Ministerial Orders signed 30 Nov 2026.
    vatRegistrationThresholdKobo: nairaToKobo(100_000_000),
    smallCompanyTurnoverThresholdKobo: nairaToKobo(100_000_000),
    smallCompanyFixedAssetsThresholdKobo: nairaToKobo(250_000_000),
    vatReturnDueDay: 21,
    whtRemittanceDueDay: 21,
    proofRequiredAboveKobo: nairaToKobo(10_000),
    whtSmallBusinessMonthlyThresholdKobo: nairaToKobo(8_000_000),
    whtSmallPayeeExempt: true,
    verified: false,
    legalBasis: 'Nigeria Tax Act 2025; NTAA 2025; Deduction of Tax at Source (Withholding) Regulations 2026; VAT (Modification) Order 2026; Income Tax (SEP) Order 2026 (effective 1 Jan 2027)',
    notes: [
      'WHT: small-business monthly supplier threshold raised from ₦2m to ₦8m — confirm.',
      'WHT: payments to self-declared small companies with a valid TIN are exempt — confirm.',
      'VAT (Modification) Order 2026 widens zero-rating/exemptions (food, medicines, education, passenger air/rail/water transport, clean-energy items).',
      'SEP Order 2026: non-resident digital providers earning ≥ ₦100m from Nigeria pay at least 4% on Nigerian-sourced profit (not modelled in calculators).',
    ],
  },
];

/** Config for `year`, falling back to the latest earlier year (or the earliest known). */
export function getTaxYearConfig(year: number): TaxYearConfig {
  const sorted = [...TAX_YEAR_CONFIGS].sort((a, b) => a.year - b.year);
  let match = sorted[0];
  for (const cfg of sorted) {
    if (cfg.year <= year) match = cfg;
  }
  return match;
}

/** Due date (YYYY-MM-DD) for a monthly return/remittance of `period` (YYYY-MM). */
export function dueDateForPeriod(period: string, dueDay: number): string {
  const [y, m] = period.split('-').map(Number);
  const nextYear = m === 12 ? y + 1 : y;
  const nextMonth = m === 12 ? 1 : m + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;
}

