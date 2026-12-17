/** Classify normalized support text in priority order, independently of the authenticated entry point. */
export function classifyStudioEcosystemSupport(normalized: string) {
  if (/(결제|환불|정산)/u.test(normalized)) {
    return { category: "billing-refund", suggestHumanEscalation: true, estimatedQueueMinutes: 4 };
  }
  if (/(권한|보안|rbac|워터마크)/u.test(normalized)) {
    return { category: "rbac-security", suggestHumanEscalation: true, estimatedQueueMinutes: 3 };
  }
  if (/(저장|복구|opfs)/u.test(normalized)) {
    return { category: "manuscript-recovery", suggestHumanEscalation: false, estimatedQueueMinutes: 2 };
  }
  return { category: "general", suggestHumanEscalation: false, estimatedQueueMinutes: 5 };
}
