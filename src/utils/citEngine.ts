/**
 * citEngine.ts — Nigerian Company Income Tax (CIT) Calculation Engine
 *
 * Two regimes, chosen by tax year:
 *
 *  • Nigeria Tax Act 2025 (tax years 2026 onwards)
 *    - Small company (turnover ≤ the configured limit, fixed assets ≤ the
 *      configured limit, not a professional-services firm): 0% CIT and no
 *      Development Levy.
 *    - All other companies: 30% CIT.
 *    - 4% Development Levy on assessable profit (replaces Tertiary Education
 *      Tax, IT/NITDA levy, NASENI levy and Police Trust Fund levy).
 *    - The 0.5%-of-turnover minimum tax is repealed. Large groups
 *      (turnover ≥ ₦50bn) are subject to a 15% minimum effective tax rate;
 *      a top-up is computed when CIT falls below 15% of profit.
 *    - Thresholds come from nrs/taxYearConfig (admin-editable).
 *
 *  • Legacy CITA (tax years up to 2025), kept for prior-year computations:
 *    0% / 20% / 30% tiers, 0.5% minimum tax, 2.5% Education Tax, 1% Tech Levy.
 */

import { getTaxYearConfig } from '../nrs/taxYearConfig';
import { koboToNaira } from '../nrs/money';

// ─── Constants ───────────────────────────────────────────────────────────────

export interface CITTier {
  label: string;
  description: string;
  maxTurnover: number;
  rate: number;
  rateLabel: string;
}

export type CITRegime = 'NTA_2025' | 'LEGACY_CITA';

/** First tax year governed by the Nigeria Tax Act 2025. */
export const NTA_FIRST_YEAR = 2026;

/** Legacy (pre-2026) CITA tiers by company size. */
export const LEGACY_CIT_TIERS: readonly CITTier[] = [
  { label: 'Small Company', description: 'Gross turnover ≤ ₦25 million', maxTurnover: 25_000_000, rate: 0, rateLabel: '0%' },
  { label: 'Medium Company', description: '₦25M < turnover ≤ ₦100 million', maxTurnover: 100_000_000, rate: 0.20, rateLabel: '20%' },
  { label: 'Large Company', description: 'Turnover > ₦100 million', maxTurnover: Infinity, rate: 0.30, rateLabel: '30%' },
] as const;

/** Legacy minimum tax rate: 0.5% of gross turnover (repealed from 2026). */
export const MINIMUM_TAX_RATE = 0.005;

/** Legacy Education Tax rate: 2.5% of assessable profit (replaced by the Development Levy). */
export const EDT_RATE = 0.025;

/** Legacy Technology levy rate: 1% of profit before tax (replaced by the Development Levy). */
export const TECH_LEVY_RATE = 0.01;

/** NTA 2025 Development Levy: 4% of assessable profit for non-small companies. */
export const DEVELOPMENT_LEVY_RATE = 0.04;

/** NTA 2025 standard CIT rate for companies that are not small. */
export const NTA_CIT_RATE = 0.30;

/** NTA 2025 minimum effective tax rate for large groups. */
export const MINIMUM_ETR = 0.15;

/** Turnover at or above which the 15% minimum ETR applies. */
export const MINIMUM_ETR_TURNOVER = 50_000_000_000;

function formatMillions(naira: number): string {
  return `₦${(naira / 1_000_000).toLocaleString('en-NG', { maximumFractionDigits: 0 })} million`;
}

/** The regime that governs a given tax year. */
export function citRegimeForYear(year: number): CITRegime {
  return year >= NTA_FIRST_YEAR ? 'NTA_2025' : 'LEGACY_CITA';
}

/** CIT tiers for a tax year (NTA tiers read the admin-configured small-company limit). */
export function getCitTiers(year: number = new Date().getFullYear()): CITTier[] {
  if (citRegimeForYear(year) === 'LEGACY_CITA') return [...LEGACY_CIT_TIERS];
  const cfg = getTaxYearConfig(year);
  const turnoverLimit = koboToNaira(cfg.smallCompanyTurnoverThresholdKobo);
  const assetLimit = cfg.smallCompanyFixedAssetsThresholdKobo !== undefined
    ? koboToNaira(cfg.smallCompanyFixedAssetsThresholdKobo)
    : undefined;
  return [
    {
      label: 'Small Company',
      description: `Turnover ≤ ${formatMillions(turnoverLimit)}${assetLimit !== undefined ? ` and fixed assets ≤ ${formatMillions(assetLimit)}` : ''} (not professional services)`,
      maxTurnover: turnoverLimit,
      rate: 0,
      rateLabel: '0%',
    },
    {
      label: 'Other Companies',
      description: `Turnover > ${formatMillions(turnoverLimit)} — 30% CIT + 4% Development Levy`,
      maxTurnover: Infinity,
      rate: NTA_CIT_RATE,
      rateLabel: '30%',
    },
  ];
}

/** Tiers under the law in force today (kept for existing imports). */
export const CIT_TIERS: readonly CITTier[] = getCitTiers(NTA_FIRST_YEAR);

// ─── Types ───────────────────────────────────────────────────────────────────

export interface CITInput {
  grossTurnover: number;
  totalRevenue: number;
  allowableExpenses: number;
  capitalAllowances: number;
  /** Losses brought forward from prior years */
  lossesCarriedForward: number;
  /** Legacy (≤ 2025) only: whether the company operates in a tech-levy sector */
  isTechLevySector?: boolean;
  /** Tax year being computed. Defaults to the current calendar year. */
  taxYear?: number;
  /** NTA 2025: total fixed assets (₦), tested against the small-company asset limit. */
  fixedAssets?: number;
  /** NTA 2025: professional-services firms cannot be small companies. */
  isProfessionalServices?: boolean;
  /**
   * Admin-approved override of the turnover classification:
   * 'small' forces the 0% tier, 'standard' forces the 30% tier.
   */
  bracketOverride?: 'auto' | 'small' | 'standard';
}

export interface CITResult {
  regime: CITRegime;
  taxYear: number;
  companyClassification: string;
  classificationDescription: string;
  citRate: number;
  citRateLabel: string;
  grossTurnover: number;
  totalRevenue: number;
  allowableExpenses: number;
  capitalAllowances: number;
  lossesCarriedForward: number;
  assessableProfit: number;
  totalProfitAfterLosses: number;
  citLiability: number;
  /** Legacy minimum tax (0 under NTA 2025). */
  minimumTax: number;
  applicableTax: number;
  isMinimumTaxApplied: boolean;
  /** Legacy Education Tax (0 under NTA 2025). */
  educationTax: number;
  /** Legacy Technology Levy (0 under NTA 2025). */
  techLevy: number;
  /** NTA 2025 Development Levy (0 for legacy years and small companies). */
  developmentLevy: number;
  /** NTA 2025 15% minimum ETR top-up for large groups (usually 0). */
  minimumEtrTopUp: number;
  totalTaxPayable: number;
  effectiveRate: number;
  /** True when the tier came from an admin override rather than turnover. */
  isBracketOverridden: boolean;
  /** Why a company over the small-company turnover limit was not treated as small (NTA only). */
  smallCompanyDisqualifier?: string;
}

// ─── CIT Calculation ─────────────────────────────────────────────────────────

/**
 * Determine company classification from gross turnover for a tax year.
 */
export function classifyCompany(grossTurnover: number, taxYear: number = new Date().getFullYear()): CITTier {
  const tiers = getCitTiers(taxYear);
  for (const tier of tiers) {
    if (grossTurnover <= tier.maxTurnover) return tier;
  }
  return tiers[tiers.length - 1];
}

/**
 * Resolve the tier, honouring an admin bracket override when present.
 */
export function resolveCompanyTier(
  grossTurnover: number,
  bracketOverride: CITInput['bracketOverride'] = 'auto',
  taxYear: number = new Date().getFullYear(),
): CITTier {
  const tiers = getCitTiers(taxYear);
  if (bracketOverride === 'small') return tiers[0];
  if (bracketOverride === 'standard') return tiers[tiers.length - 1];
  return classifyCompany(grossTurnover, taxYear);
}

/** NTA 2025 small-company test, including the asset and professional-services conditions. */
function ntaTier(input: CITInput, taxYear: number): { tier: CITTier; disqualifier?: string } {
  const tiers = getCitTiers(taxYear);
  const [small, other] = tiers;
  if (input.bracketOverride === 'small') return { tier: small };
  if (input.bracketOverride === 'standard') return { tier: other };
  if (input.grossTurnover > small.maxTurnover) return { tier: other };

  const cfg = getTaxYearConfig(taxYear);
  if (input.isProfessionalServices) {
    return { tier: other, disqualifier: 'Professional-services firms are excluded from small-company status.' };
  }
  if (cfg.smallCompanyFixedAssetsThresholdKobo !== undefined && (input.fixedAssets ?? 0) > koboToNaira(cfg.smallCompanyFixedAssetsThresholdKobo)) {
    return { tier: other, disqualifier: `Fixed assets exceed the small-company limit of ${formatMillions(koboToNaira(cfg.smallCompanyFixedAssetsThresholdKobo))}.` };
  }
  return { tier: small };
}

/**
 * Full CIT calculation for the input's tax year.
 */
export function calculateCIT(input: CITInput): CITResult {
  const taxYear = input.taxYear ?? new Date().getFullYear();
  const regime = citRegimeForYear(taxYear);

  // Assessable Profit = Revenue - Allowable Expenses - Capital Allowances
  const assessableProfit = Math.max(
    0,
    input.totalRevenue - input.allowableExpenses - input.capitalAllowances,
  );
  // Total Profit after deducting losses carried forward
  const totalProfitAfterLosses = Math.max(0, assessableProfit - input.lossesCarriedForward);

  const base = {
    regime,
    taxYear,
    grossTurnover: input.grossTurnover,
    totalRevenue: input.totalRevenue,
    allowableExpenses: input.allowableExpenses,
    capitalAllowances: input.capitalAllowances,
    lossesCarriedForward: input.lossesCarriedForward,
    assessableProfit,
    totalProfitAfterLosses,
    isBracketOverridden: !!input.bracketOverride && input.bracketOverride !== 'auto',
  };

  const effectiveRateOf = (total: number) =>
    input.grossTurnover > 0 ? (total / input.grossTurnover) * 100 : 0;

  if (regime === 'NTA_2025') {
    const { tier, disqualifier } = ntaTier(input, taxYear);
    const isSmall = tier.rate === 0;
    const citLiability = totalProfitAfterLosses * tier.rate;
    const developmentLevy = isSmall ? 0 : assessableProfit * DEVELOPMENT_LEVY_RATE;
    const minimumEtrTopUp = !isSmall && input.grossTurnover >= MINIMUM_ETR_TURNOVER
      ? Math.max(0, totalProfitAfterLosses * MINIMUM_ETR - citLiability)
      : 0;
    const totalTaxPayable = citLiability + developmentLevy + minimumEtrTopUp;
    return {
      ...base,
      companyClassification: tier.label,
      classificationDescription: tier.description,
      citRate: tier.rate,
      citRateLabel: tier.rateLabel,
      citLiability,
      minimumTax: 0,
      applicableTax: citLiability,
      isMinimumTaxApplied: false,
      educationTax: 0,
      techLevy: 0,
      developmentLevy,
      minimumEtrTopUp,
      totalTaxPayable,
      effectiveRate: effectiveRateOf(totalTaxPayable),
      smallCompanyDisqualifier: disqualifier,
    };
  }

  // ── Legacy CITA (≤ 2025) ──
  const tier = resolveCompanyTier(input.grossTurnover, input.bracketOverride, taxYear);
  const citLiability = totalProfitAfterLosses * tier.rate;
  // Minimum Tax: 0.5% of gross turnover (small companies exempt)
  const minimumTax = tier.rate === 0 ? 0 : input.grossTurnover * MINIMUM_TAX_RATE;
  const isMinimumTaxApplied = tier.rate > 0 && citLiability < minimumTax;
  const applicableTax = tier.rate === 0 ? 0 : Math.max(citLiability, minimumTax);
  // Education Tax: 2.5% of assessable profit (medium + large companies only)
  const educationTax = tier.rate > 0 ? assessableProfit * EDT_RATE : 0;
  // Technology Levy: 1% of PBT (only for qualifying sectors with turnover > ₦25M)
  const techLevy = input.isTechLevySector && tier.rate > 0 ? totalProfitAfterLosses * TECH_LEVY_RATE : 0;
  const totalTaxPayable = applicableTax + educationTax + techLevy;

  return {
    ...base,
    companyClassification: tier.label,
    classificationDescription: tier.description,
    citRate: tier.rate,
    citRateLabel: tier.rateLabel,
    citLiability,
    minimumTax,
    applicableTax,
    isMinimumTaxApplied,
    educationTax,
    techLevy,
    developmentLevy: 0,
    minimumEtrTopUp: 0,
    totalTaxPayable,
    effectiveRate: effectiveRateOf(totalTaxPayable),
  };
}
