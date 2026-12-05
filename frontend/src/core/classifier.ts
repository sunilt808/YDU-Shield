export type Sensitivity = 'PROHIBITED' | 'SENSITIVE_RAW' | 'DERIVED' | 'PUBLIC'
export type FieldInfo = {
  key: string
  label: string
  sensitivity: Sensitivity
  description: string
  allowedRemote: boolean
  category: 'identity' | 'financial' | 'derived' | 'preference'
}

const define = (
  key: string,
  label: string,
  sensitivity: Sensitivity,
  description: string,
  category: FieldInfo['category'],
): FieldInfo => ({ key, label, sensitivity, description, category, allowedRemote: sensitivity === 'DERIVED' || sensitivity === 'PUBLIC' })

export const FIELD_TAXONOMY: Record<string, FieldInfo> = {
  pan_number: define('pan_number', 'PAN Number', 'PROHIBITED', 'Tax identity — never transmitted', 'identity'),
  aadhaar_number: define('aadhaar_number', 'Aadhaar Number', 'PROHIBITED', 'National identity — never transmitted', 'identity'),
  account_number: define('account_number', 'Bank Account No.', 'PROHIBITED', 'Financial identity — never transmitted', 'identity'),
  ifsc_code: define('ifsc_code', 'IFSC Code', 'PROHIBITED', 'Bank routing — never transmitted', 'identity'),
  exact_income: define('exact_income', 'Monthly Income', 'SENSITIVE_RAW', 'Exact income stays local; band shared only', 'financial'),
  exact_expenses: define('exact_expenses', 'Monthly Expenses', 'SENSITIVE_RAW', 'Exact expenses stay local; DTI bucket shared', 'financial'),
  exact_balance: define('exact_balance', 'Account Balance', 'SENSITIVE_RAW', 'Exact savings balance stays local and is not used to infer credit utilization', 'financial'),
  loan_amount: define('loan_amount', 'Loan Amount', 'SENSITIVE_RAW', 'Exact amount stays local', 'financial'),
  credit_limit: define('credit_limit', 'Credit Limit', 'SENSITIVE_RAW', 'Exact limit stays local', 'financial'),
  credit_outstanding: define('credit_outstanding', 'Credit Outstanding', 'SENSITIVE_RAW', 'Exact outstanding balance stays local; utilization category may be shared', 'financial'),
  loan_emi: define('loan_emi', 'Existing EMI', 'SENSITIVE_RAW', 'Exact EMI stays local', 'financial'),
  deductions: define('deductions', 'Eligible Tax Deductions', 'SENSITIVE_RAW', 'Exact entered deductions stay local; eligibility is not verified', 'financial'),
  income_band: define('income_band', 'Income Band', 'DERIVED', 'Coarsened income range — safe to share', 'derived'),
  dti_bucket: define('dti_bucket', 'DTI Bucket', 'DERIVED', 'Debt-to-income tier — safe to share', 'derived'),
  credit_tier: define('credit_tier', 'Credit Utilization Tier', 'DERIVED', 'Outstanding-to-limit category; unknown when either value is unavailable', 'derived'),
  city_tier: define('city_tier', 'City Tier', 'PUBLIC', 'Broad regional classification', 'preference'),
  loan_purpose: define('loan_purpose', 'Loan Purpose', 'PUBLIC', 'General purpose category', 'preference'),
}

const prohibitedPatterns = [
  /^[A-Z]{5}[0-9]{4}[A-Z]$/i,
  /^\d{12}$/,
  /^[A-Z]{4}0[A-Z0-9]{6}$/i,
  /^[\w.-]{2,}@[a-z]{2,}$/i,
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  /^(?:\+91[-\s]?)?[6-9]\d{9}$/,
]

function validLuhn(raw: string): boolean {
  const digits = raw.replace(/[\s-]/g, '')
  if (!/^\d{13,19}$/.test(digits)) return false
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i])
    if (double) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2
    sum += digit
    double = !double
  }
  return sum % 10 === 0
}

export function classifyField(name: string, value?: unknown): FieldInfo {
  const key = name.trim().toLowerCase()
  const known = FIELD_TAXONOMY[key]
  if (known) return known
  if (typeof value === 'string') {
    const candidate = value.trim()
    if (validLuhn(candidate) || prohibitedPatterns.some((pattern) => pattern.test(candidate))) {
      return define(key, name, 'PROHIBITED', 'Pattern match — classified prohibited', 'identity')
    }
  }
  return define(key, name || 'Unknown field', 'PROHIBITED', 'Unknown field — conservative default', 'identity')
}

export const SENSITIVITY_UI: Record<Sensitivity, { icon: string; badge: string; cls: string }> = {
  PROHIBITED: { icon: '🔴', badge: 'Prohibited', cls: 'badge-red' },
  SENSITIVE_RAW: { icon: '🟠', badge: 'Sensitive', cls: 'badge-amber' },
  DERIVED: { icon: '🟡', badge: 'Derived', cls: 'badge-blue' },
  PUBLIC: { icon: '🟢', badge: 'Public', cls: 'badge-green' },
}
