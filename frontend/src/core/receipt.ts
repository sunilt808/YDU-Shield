// A plain-language account of one operation, built only from what the app recorded about it.
type ReceiptInput = {
  opId: string
  policy: { decision: string; reason: string; fieldsUsed: string[] }
  wireBytes?: number
  serverResult?: unknown
  cohortVector?: Record<string, string>
}

export function buildReceipt(result: ReceiptInput): Array<[string, string]> {
  const { decision, reason, fieldsUsed } = result.policy
  const randomized = reason.includes('Local randomized response enabled')
  const answered = result.serverResult !== undefined
  const where: Record<string, string> = {
    LOCAL_ONLY: 'In your browser',
    TRANSFORM_AND_SEND: answered ? 'Bands computed in your browser, lookup on the server' : 'Remote lookup did not complete',
    REMOTE_SAFE: 'On the server, with no personal inputs',
    QUEUED: 'Waiting in your browser',
    BLOCKED: 'Nowhere: the operation was blocked',
  }
  let sent = 'Nothing'
  if (decision === 'TRANSFORM_AND_SEND') {
    sent = answered
      ? `${Object.keys(result.cohortVector ?? {}).length} cohort bands plus request metadata (${result.wireBytes ?? 0} bytes)`
      : 'Unconfirmed: the request failed and may have reached the server'
  } else if (decision === 'QUEUED') sent = 'Nothing confirmed yet: the cohort bands are queued'
  else if (decision === 'REMOTE_SAFE') sent = 'A request with no profile data'

  let rebuilt = 'Not applicable'
  if (answered && result.opId === 'rate_percentile') rebuilt = 'Your rate was worked out in the browser from the cohort curve and your private debt-to-income ratio'
  else if (answered && result.opId === 'benchmark_comparison') rebuilt = 'Your own savings rate was computed in the browser and shown beside the cohort answer'
  else if (answered && decision === 'TRANSFORM_AND_SEND') rebuilt = 'Cohort answer shown as received'
  else if (decision === 'LOCAL_ONLY') rebuilt = 'Computed entirely from your own values'

  const noise = randomized
    ? 'Randomized response applied (ε = 1 for this release)'
    : decision === 'TRANSFORM_AND_SEND' || decision === 'QUEUED'
      ? 'None: bands are coarse but truthful, not differentially private'
      : 'Not applicable'

  return [
    ['Where it ran', where[decision] ?? decision],
    ['Why', reason],
    ['Fields read locally', fieldsUsed.join(', ') || 'None'],
    ['What left the device', sent],
    ['Noise added', noise],
    ['How the result was built', rebuilt],
  ]
}
