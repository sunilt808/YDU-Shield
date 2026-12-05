import type { FinanceProfile, InsightResult } from './model'

const money = (amount: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount)

export function calculateInsight(key: string, profile: FinanceProfile): InsightResult {
  const surplus = profile.monthlyIncome - profile.monthlySpending

  if (key === 'surplus') {
    return {
      title: 'Monthly breathing room',
      value: money(surplus),
      caption: surplus >= 0 ? 'After your usual spending' : 'Spending currently exceeds income',
      fields: ['Monthly take-home', 'Monthly spending'],
      rationale: 'Subtracted spending from income entirely in this browser session.',
    }
  }

  if (key === 'savings') {
    const ratio = profile.monthlyIncome > 0 ? (surplus / profile.monthlyIncome) * 100 : 0
    return {
      title: 'Savings pace',
      value: `${ratio.toFixed(1)}%`,
      caption: 'Share of income left after spending',
      fields: ['Monthly take-home', 'Monthly spending'],
      rationale: 'Calculated locally from the difference between income and spending.',
    }
  }

  if (key === 'debt') {
    const ratio = profile.monthlyIncome > 0 ? (profile.monthlyDebt / profile.monthlyIncome) * 100 : 0
    return {
      title: 'Debt share',
      value: `${ratio.toFixed(1)}%`,
      caption: 'Monthly payments as a share of income',
      fields: ['Monthly debt payments', 'Monthly take-home'],
      rationale: 'Divided monthly debt payments by monthly take-home. No values were sent.',
    }
  }

  const months = profile.monthlySpending > 0 ? profile.liquidSavings / profile.monthlySpending : 0
  return {
    title: 'Cash runway',
    value: `${months.toFixed(1)} months`,
    caption: 'Savings measured against usual spending',
    fields: ['Cash savings', 'Monthly spending'],
    rationale: 'Estimated locally by comparing cash savings with monthly spending.',
  }
}

export function makeCoarsePreview(profile: FinanceProfile): Record<string, string> {
  const annualIncome = profile.monthlyIncome * 12
  const debtShare = profile.monthlyIncome > 0 ? profile.monthlyDebt / profile.monthlyIncome : 1
  const savingsMonths =
    profile.monthlySpending > 0 ? profile.liquidSavings / profile.monthlySpending : 0

  return {
    income_range:
      annualIncome < 40000
        ? 'below 40k'
        : annualIncome < 80000
          ? '40–80k'
          : annualIncome < 150000
            ? '80–150k'
            : '150k+',
    debt_load: debtShare < 0.2 ? 'light' : debtShare < 0.4 ? 'moderate' : 'heavy',
    cash_buffer: savingsMonths < 1 ? 'under 1 month' : savingsMonths < 3 ? '1–3 months' : '3+ months',
    region_group: profile.region,
    goal_category: profile.goal,
  }
}

export function formatMoney(value: number): string {
  return money(value)
}
