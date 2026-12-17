import { DEVELOPER_TOOL_SLOTS, buildDeveloperAccessPlan } from "./developer-access-plan";

/** API·MCP 개방 준비 상태와 도구 목록. 실제 개방은 활성화 뒤 단계다. */
export function DeveloperAccessPlanSection() {
  const plan = buildDeveloperAccessPlan({
    operatorActivated: false,
    billingDecided: false,
    abusePolicyReady: false,
  });
  return (
    <section className="mt-5 rounded-2xl border border-line bg-card p-5">
      <h2 className="text-lg font-bold text-fg">API·MCP 개방 준비</h2>
      <p className="mt-2 text-sm leading-6 text-fg-2 break-keep">{plan.summaryKo}</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {DEVELOPER_TOOL_SLOTS.map((tool) => (
          <li key={tool.id} className="rounded-xl border border-line bg-panel/50 p-3">
            <span className="block text-sm font-bold text-fg">{tool.labelKo}</span>
            <span className="mt-0.5 block text-xs text-fg-3">
              {tool.scopeKo}
              {tool.requiresApproval ? " · 호출마다 승인 필요" : " · 읽기 전용"}
            </span>
          </li>
        ))}
      </ul>
      <ul className="mt-3 space-y-1 text-xs text-fg-2">
        {plan.abusePreventionKo.map((item) => (
          <li key={item}>○ {item}</li>
        ))}
      </ul>
    </section>
  );
}
