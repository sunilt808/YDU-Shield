import { describe, expect, it } from 'vitest'
import { calculateInsight } from './finance'

function taxAt(taxableIncome: number) {
  return calculateInsight('tax_estimate', { monthlyIncome: (taxableIncome + 75_000) / 12, deductions: 0 })
}

describe('FY2024-25 new-regime tax boundaries', () => {
  it('applies the Section 87A rebate through ₹7,00,000', () => {
    expect(taxAt(700_000).value).toBe('₹0')
  })

  it('applies marginal relief immediately above ₹7,00,000', () => {
    expect(taxAt(700_001).value).toBe('₹1')
  })

  it('computes the expected slab tax at ₹7.75 lakh and ₹12 lakh', () => {
    expect(taxAt(775_000).value).toBe('₹33,800')
    expect(taxAt(1_200_000).value).toBe('₹93,600')
  })
})
