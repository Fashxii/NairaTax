/**
 * phase2Engines.test.ts — Unit tests for Phase 2 Tax Calculation Engines:
 * CIT Engine, WHT Engine, Capital Allowances Engine, Stamp Duty, and CGT
 */

import { describe, it, expect } from 'vitest';
import {
  classifyCompany,
  calculateCIT,
  getCitTiers,
} from './citEngine';
import {
  WHT_RATE_SCHEDULE,
  getWHTRate,
  calculateWHT,
  generateCreditNoteRef,
  computeWHTSummary,
  WHTTransaction,
} from './whtEngine';
import {
  ASSET_CLASSES,
  calculateAssetAllowance,
  calculatePortfolioAllowances,
} from './capitalAllowances';
import {
  calculateStampDuty,
  STAMP_DUTY_CATEGORIES,
  calculateCGT,
} from './taxEngine';

// ─── CIT Engine Tests ────────────────────────────────────────────────────────

describe('CIT Engine — Nigeria Tax Act 2025 (2026 onwards)', () => {
  const base = { allowableExpenses: 0, capitalAllowances: 0, lossesCarriedForward: 0, taxYear: 2026 };

  it('classifies companies up to the ₦100m small-company limit as small (0%)', () => {
    expect(classifyCompany(100_000_000, 2026).rate).toBe(0);
    expect(classifyCompany(100_000_001, 2026).rate).toBe(0.30);
    expect(getCitTiers(2026)).toHaveLength(2);
  });

  it('charges 30% CIT plus the 4% Development Levy and no minimum tax or EDT', () => {
    // Assessable profit 20M → CIT 6M, Development Levy 800k
    const r = calculateCIT({ ...base, grossTurnover: 150_000_000, totalRevenue: 150_000_000, allowableExpenses: 125_000_000, capitalAllowances: 5_000_000 });
    expect(r.regime).toBe('NTA_2025');
    expect(r.assessableProfit).toBe(20_000_000);
    expect(r.citLiability).toBe(6_000_000);
    expect(r.developmentLevy).toBe(800_000);
    expect(r.minimumTax).toBe(0);
    expect(r.educationTax).toBe(0);
    expect(r.techLevy).toBe(0);
    expect(r.totalTaxPayable).toBe(6_800_000);
  });

  it('exempts small companies from CIT and the Development Levy', () => {
    const r = calculateCIT({ ...base, grossTurnover: 80_000_000, totalRevenue: 80_000_000, allowableExpenses: 40_000_000 });
    expect(r.companyClassification).toBe('Small Company');
    expect(r.totalTaxPayable).toBe(0);
  });

  it('denies small-company status to professional-services firms and asset-heavy companies', () => {
    const pro = calculateCIT({ ...base, grossTurnover: 50_000_000, totalRevenue: 50_000_000, allowableExpenses: 30_000_000, isProfessionalServices: true });
    expect(pro.citRate).toBe(0.30);
    expect(pro.smallCompanyDisqualifier).toMatch(/Professional-services/);
    const assets = calculateCIT({ ...base, grossTurnover: 50_000_000, totalRevenue: 50_000_000, allowableExpenses: 30_000_000, fixedAssets: 300_000_000 });
    expect(assets.citRate).toBe(0.30);
    expect(assets.smallCompanyDisqualifier).toMatch(/Fixed assets/);
  });

  it('no longer applies the 0.5% turnover minimum tax at break-even', () => {
    const r = calculateCIT({ ...base, grossTurnover: 150_000_000, totalRevenue: 150_000_000, allowableExpenses: 150_000_000 });
    expect(r.totalTaxPayable).toBe(0);
    expect(r.isMinimumTaxApplied).toBe(false);
  });

  it('deducts losses carried forward before CIT', () => {
    const r = calculateCIT({ ...base, grossTurnover: 200_000_000, totalRevenue: 200_000_000, allowableExpenses: 185_000_000, lossesCarriedForward: 10_000_000 });
    expect(r.totalProfitAfterLosses).toBe(5_000_000);
    expect(r.citLiability).toBe(1_500_000);
  });
});

describe('CIT Engine — legacy CITA (2025 and earlier)', () => {
  const legacy = { capitalAllowances: 0, lossesCarriedForward: 0, isTechLevySector: false, taxYear: 2025 };

  it('keeps the 0% / 20% / 30% tiers', () => {
    expect(classifyCompany(25_000_000, 2025).label).toBe('Small Company');
    expect(classifyCompany(25_000_001, 2025).rate).toBe(0.20);
    expect(classifyCompany(100_000_001, 2025).rate).toBe(0.30);
  });

  it('calculates medium-company CIT with Education Tax', () => {
    const r = calculateCIT({ ...legacy, grossTurnover: 60_000_000, totalRevenue: 60_000_000, allowableExpenses: 35_000_000, capitalAllowances: 5_000_000 });
    expect(r.regime).toBe('LEGACY_CITA');
    expect(r.citLiability).toBe(4_000_000);
    expect(r.educationTax).toBe(500_000);
    expect(r.developmentLevy).toBe(0);
    expect(r.totalTaxPayable).toBe(4_500_000);
  });

  it('applies the 0.5% minimum tax when profit is low', () => {
    const r = calculateCIT({ ...legacy, grossTurnover: 150_000_000, totalRevenue: 150_000_000, allowableExpenses: 150_000_000 });
    expect(r.minimumTax).toBe(750_000);
    expect(r.isMinimumTaxApplied).toBe(true);
  });

  it('applies the 1% tech levy for qualifying sectors', () => {
    const r = calculateCIT({ ...legacy, grossTurnover: 80_000_000, totalRevenue: 80_000_000, allowableExpenses: 40_000_000, capitalAllowances: 10_000_000, isTechLevySector: true });
    expect(r.techLevy).toBe(300_000);
  });
});

// ─── WHT Engine Tests ────────────────────────────────────────────────────────

describe('WHT Engine', () => {
  it('contains standard statutory payment types', () => {
    expect(WHT_RATE_SCHEDULE.length).toBeGreaterThanOrEqual(10);
    const dividendEntry = WHT_RATE_SCHEDULE.find(e => e.id === 'dividends');
    expect(dividendEntry).toBeDefined();
    expect(dividendEntry?.companyRate).toBe(0.10);
    expect(dividendEntry?.individualRate).toBe(0.10);
  });

  it('differentiates corporate vs individual rates for professional fees', () => {
    const companyRate = getWHTRate('professional-fees', 'company');
    const individualRate = getWHTRate('professional-fees', 'individual');
    expect(companyRate).toBe(0.10);
    expect(individualRate).toBe(0.05);
  });

  it('calculates WHT deduction accurately', () => {
    // ₦1,000,000 professional fee paid to individual (5% WHT)
    const result = calculateWHT(1_000_000, 'professional-fees', 'individual');
    expect(result.whtRate).toBe(0.05);
    expect(result.whtAmount).toBe(50_000);
    expect(result.netPayment).toBe(950_000);
  });

  it('generates valid credit note reference pattern', () => {
    const ref = generateCreditNoteRef();
    const currentYear = new Date().getFullYear().toString();
    expect(ref).toMatch(new RegExp(`^WHT-CR-${currentYear}-\\d{6}$`));
  });

  it('computes WHT summary aggregates correctly', () => {
    const transactions: WHTTransaction[] = [
      {
        id: 'tx-1',
        date: '2026-01-15',
        payeeType: 'company',
        payeeName: 'Alpha Ltd',
        paymentType: 'Rent',
        grossAmount: 5_000_000,
        whtRate: 0.10,
        whtAmount: 500_000,
        netPayment: 4_500_000,
        status: 'remitted',
      },
      {
        id: 'tx-2',
        date: '2026-02-10',
        payeeType: 'individual',
        payeeName: 'John Consultant',
        paymentType: 'Professional / Consultancy Fees',
        grossAmount: 2_000_000,
        whtRate: 0.05,
        whtAmount: 100_000,
        netPayment: 1_900_000,
        status: 'pending',
      },
    ];

    const summary = computeWHTSummary(transactions);
    expect(summary.totalGrossPayments).toBe(7_000_000);
    expect(summary.totalWHTDeducted).toBe(600_000);
    expect(summary.totalNetPayments).toBe(6_400_000);
    expect(summary.pendingRemittance).toBe(100_000);
    expect(summary.remittedTotal).toBe(500_000);
    expect(summary.byPaymentType).toHaveLength(2);
  });
});

// ─── Capital Allowances Engine Tests ─────────────────────────────────────────

describe('Capital Allowances Engine', () => {
  it('provides at least 10 asset classes with statutory rates', () => {
    expect(ASSET_CLASSES.length).toBeGreaterThanOrEqual(10);
    const plant = ASSET_CLASSES.find(c => c.id === 'plant-machinery');
    expect(plant).toBeDefined();
    expect(plant?.initialAllowanceRate).toBe(0.50);
    expect(plant?.annualAllowanceRate).toBe(0.25);
  });

  it('calculates first year initial and annual allowances on new asset', () => {
    // ₦10,000,000 Plant & Machinery (50% IA, 25% AA)
    // IA = 10M * 50% = 5M
    // Balance after IA = 5M
    // AA = 5M * 25% = 1.25M
    // Total First Year Allowance = 6.25M
    // Written down value = 10M - 6.25M = 3.75M
    const allowance = calculateAssetAllowance(10_000_000, 'plant-machinery');

    expect(allowance).not.toBeNull();
    expect(allowance?.initialAllowance).toBe(5_000_000);
    expect(allowance?.annualAllowance).toBe(1_250_000);
    expect(allowance?.firstYearTotal).toBe(6_250_000);
    expect(allowance?.taxWrittenDownValue).toBe(3_750_000);
  });

  it('calculates total allowances across multiple assets via calculatePortfolioAllowances', () => {
    const assets = [
      {
        id: 'ast-1',
        assetClassId: 'plant-machinery',
        description: 'Generator',
        acquisitionCost: 4_000_000,
        yearAcquired: 2026,
      },
      {
        id: 'ast-2',
        assetClassId: 'motor-vehicles',
        description: 'Delivery Van',
        acquisitionCost: 6_000_000,
        yearAcquired: 2026,
      },
    ];

    const totals = calculatePortfolioAllowances(assets);
    expect(totals.totalAcquisitionCost).toBe(10_000_000);
    expect(totals.totalFirstYearAllowance).toBeGreaterThan(0);
    expect(totals.totalTaxWrittenDownValue).toBe(totals.totalAcquisitionCost - totals.totalFirstYearAllowance);
    expect(totals.entries).toHaveLength(2);
  });
});

// ─── Stamp Duty & CGT Tests ──────────────────────────────────────────────────

describe('Stamp Duty Engine', () => {
  it('covers statutory instrument categories', () => {
    expect(STAMP_DUTY_CATEGORIES.length).toBeGreaterThanOrEqual(8);
  });

  it('applies flat ₦50 on electronic transfers / bank deposits of ₦10,000 or above', () => {
    const result = calculateStampDuty('bank-deposit', 50_000);
    expect(result.dutyAmount).toBe(50);
    expect(result.isAboveThreshold).toBe(true);
  });

  it('exempts bank deposits below ₦10,000 threshold', () => {
    const result = calculateStampDuty('bank-deposit', 5_000);
    expect(result.dutyAmount).toBe(0);
    expect(result.isAboveThreshold).toBe(false);
  });

  it('applies ad valorem rates for commercial contracts (0.75%)', () => {
    // Category: contract-agreement (0.75%)
    const result = calculateStampDuty('contract-agreement', 20_000_000);
    expect(result.dutyAmount).toBe(150_000); // 20M * 0.75% = 150,000
    expect(result.isAboveThreshold).toBe(true);
  });

  it('applies ad valorem rates for share transfers (0.375%)', () => {
    // Category: share-transfer (0.375%)
    const result = calculateStampDuty('share-transfer', 10_000_000);
    expect(result.dutyAmount).toBe(37_500); // 10M * 0.375% = 37,500
    expect(result.isAboveThreshold).toBe(true);
  });
});

describe('Capital Gains Tax (CGT) Engine', () => {
  const property = {
    assetDescription: 'Commercial Plot in Lekki',
    disposalProceeds: 50_000_000,
    acquisitionCost: 30_000_000,
    improvementCosts: 2_000_000,
    legalFees: 1_000_000,
    agentCommission: 1_000_000,
    isFamilyGift: false,
  };

  it('keeps the flat 10% rate for 2025 disposals', () => {
    const result = calculateCGT({ ...property, taxYear: 2025 });
    expect(result.regime).toBe('LEGACY');
    expect(result.chargeableGain).toBe(16_000_000);
    expect(result.cgtLiability).toBe(1_600_000);
    expect(result.netProceeds).toBe(48_400_000);
  });

  it('taxes an individual gain at progressive PIT rates on top of other income (2026)', () => {
    // No other income: 16M gain → 0 on 800k, 15% on 2.2M, 18% on 9M, 21% on 4M = 330k + 1.62M + 840k
    const result = calculateCGT({ ...property, taxYear: 2026, taxpayerType: 'individual', otherTaxableIncome: 0 });
    expect(result.regime).toBe('NTA_2025');
    expect(result.cgtLiability).toBe(2_790_000);
    // Stacked on ₦50m of other income, the whole gain falls in the 25% band
    const high = calculateCGT({ ...property, taxYear: 2026, taxpayerType: 'individual', otherTaxableIncome: 50_000_000 });
    expect(high.cgtLiability).toBe(4_000_000);
    expect(high.cgtRate).toBeCloseTo(0.25);
  });

  it('taxes company gains at 30% and exempts small companies (2026)', () => {
    expect(calculateCGT({ ...property, taxYear: 2026, taxpayerType: 'company' }).cgtLiability).toBe(4_800_000);
    const small = calculateCGT({ ...property, taxYear: 2026, taxpayerType: 'company', isSmallCompany: true });
    expect(small.isExempt).toBe(true);
  });

  it('applies the share-disposal exemption limits (2026)', () => {
    const shares = { ...property, assetDescription: 'MTN Nigeria Shares', assetType: 'shares' as const, taxYear: 2026, disposalProceeds: 20_000_000, acquisitionCost: 12_000_000, improvementCosts: 0, legalFees: 50_000, agentCommission: 100_000 };
    expect(calculateCGT(shares).isExempt).toBe(true);
    expect(calculateCGT({ ...shares, shareProceeds12Months: 200_000_000 }).isExempt).toBe(false);
    expect(calculateCGT({ ...shares, shareProceeds12Months: 200_000_000, sharesReinvested: true }).isExempt).toBe(true);
  });

  it('exempts a principal private residence and family gifts', () => {
    expect(calculateCGT({ ...property, taxYear: 2026, isPrincipalResidence: true }).isExempt).toBe(true);
    expect(calculateCGT({ ...property, isFamilyGift: true }).isExempt).toBe(true);
  });

  it('still honours the NSE exemption for 2025', () => {
    const result = calculateCGT({ ...property, taxYear: 2025, isNSEListed: true });
    expect(result.isExempt).toBe(true);
    expect(result.netProceeds).toBe(50_000_000);
  });

  it('handles capital loss gracefully with 0 chargeable gain', () => {
    const result = calculateCGT({ ...property, taxYear: 2026, disposalProceeds: 5_000_000, acquisitionCost: 8_000_000, improvementCosts: 0, legalFees: 0, agentCommission: 0 });
    expect(result.chargeableGain).toBe(0);
    expect(result.cgtLiability).toBe(0);
    expect(result.netProceeds).toBe(5_000_000);
  });
});

describe('WHT small-business reliefs', () => {
  it('lets a small-company payer skip WHT up to ₦2m a month in 2026 and ₦8m from 2027', () => {
    const ctx = { payerIsSmallCompany: true, payeeHasTIN: true };
    expect(calculateWHT(1_500_000, 'professional-fees', 'company', { ...ctx, date: '2026-06-01' }).exempt).toBe(true);
    expect(calculateWHT(3_000_000, 'professional-fees', 'company', { ...ctx, date: '2026-06-01' }).exempt).toBe(false);
    expect(calculateWHT(3_000_000, 'professional-fees', 'company', { ...ctx, date: '2027-02-01' }).exempt).toBe(true);
    // Month-to-date payments count towards the limit
    expect(calculateWHT(3_000_000, 'professional-fees', 'company', { ...ctx, date: '2027-02-01', payeeMonthToDateGross: 6_000_000 }).exempt).toBe(false);
  });

  it('requires the supplier to have a TIN', () => {
    expect(calculateWHT(1_000_000, 'rent', 'company', { date: '2027-02-01', payerIsSmallCompany: true, payeeHasTIN: false }).whtAmount).toBe(100_000);
  });

  it('exempts payments to self-declared small companies with a TIN from 2027 only', () => {
    const ctx = { payeeIsSmallCompany: true, payeeHasTIN: true };
    expect(calculateWHT(10_000_000, 'supply', 'company', { ...ctx, date: '2026-12-01' }).exempt).toBe(false);
    const r = calculateWHT(10_000_000, 'supply', 'company', { ...ctx, date: '2027-01-15' });
    expect(r.exempt).toBe(true);
    expect(r.netPayment).toBe(10_000_000);
  });
});
