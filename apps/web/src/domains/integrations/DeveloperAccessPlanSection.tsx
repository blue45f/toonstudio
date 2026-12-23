import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { DEVELOPER_TOOL_SLOTS, buildDeveloperAccessPlan } from "./developer-access-plan";

/** API·MCP 개방 준비 상태와 도구 목록. 실제 개방은 활성화 뒤 단계다. */
export function DeveloperAccessPlanSection() {
  const bt = useBilingual("DeveloperAccessPlanSection");
  const plan = buildDeveloperAccessPlan({
    operatorActivated: false,
    billingDecided: false,
    abusePolicyReady: false,
  });
  return (
    <section className="mt-5 rounded-2xl border border-line bg-card p-5">
      <h2 className="text-lg font-bold text-fg">{bt("API·MCP 개방 준비", "API and MCP access")}</h2>
      <p className="mt-2 text-sm leading-6 text-fg-2 break-keep">{bt(plan.summaryKo, plan.summaryEn)}</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {DEVELOPER_TOOL_SLOTS.map((tool) => (
          <li key={tool.id} className="rounded-xl border border-line bg-panel/50 p-3">
            <span className="block text-sm font-bold text-fg">{bt(tool.labelKo, tool.labelEn)}</span>
            <span className="mt-0.5 block text-xs text-fg-3">
              {bt(tool.scopeKo, tool.scopeEn)} · {tool.requiresApproval ? bt("호출마다 승인 필요", "approval on every call") : bt("읽기 전용", "read only")}
            </span>
          </li>
        ))}
      </ul>
      <ul className="mt-3 space-y-1 text-xs text-fg-2">
        {plan.abusePreventionKo.map((item, index) => (
          <li key={item}>○ {bt(item, plan.abusePreventionEn[index] ?? item)}</li>
        ))}
      </ul>
    </section>
  );
}
