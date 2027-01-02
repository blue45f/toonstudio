import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { fetchDeveloperApiStatus } from "./api-key-hub/developer-api-key-client";
import { DEVELOPER_TOOL_SLOTS, buildDeveloperAccessPlan } from "./developer-access-plan";

/** 개발자 API 키 카드 딥링크 — 발급은 설정 허브의 발급 그룹에서만 한다. */
export const DEVELOPER_API_KEY_DEEP_LINK = "/settings/api-keys?key=developer#api-key-developer";

/**
 * API·MCP 개방 준비 상태와 도구 목록. 실제 개방은 활성화 뒤 단계다.
 *
 * 운영자 활성화 여부는 서버 상태(GET /developer/status)를 읽기 전용으로
 * 확인한다. 조회에 실패하면 닫힌 상태로 표시하고, 이 섹션에서는 키를
 * 발급하지 않는다.
 */
export function DeveloperAccessPlanSection() {
  const bt = useBilingual("DeveloperAccessPlanSection");
  const [operatorActivated, setOperatorActivated] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const status = await fetchDeveloperApiStatus();
        if (!cancelled) setOperatorActivated(status.enabled);
      } catch {
        if (!cancelled) setOperatorActivated(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const plan = buildDeveloperAccessPlan({
    operatorActivated: operatorActivated === true,
    billingDecided: false,
    abusePolicyReady: false,
  });
  return (
    <section className="mt-5 rounded-2xl border border-line bg-card p-5">
      <h2 className="text-lg font-bold text-fg">{bt("API·MCP 개방 준비", "API and MCP access")}</h2>
      <p className="mt-2 text-sm leading-6 text-fg-2 break-keep">{bt(plan.summaryKo, plan.summaryEn)}</p>
      <p role="status" className="mt-2 text-sm text-fg-2 break-keep">
        {operatorActivated === null
          ? bt("개발자 API 활성화 상태를 확인하는 중이에요…", "Checking developer API activation…")
          : operatorActivated
            ? bt(
                "개발자 API가 활성화돼 있어요. 키 발급·폐기는 설정의 API 키 허브에서 해요.",
                "The developer API is activated. Issue and revoke keys in the API key hub in settings.",
              )
            : bt(
                "개발자 API는 아직 활성화되지 않아 키를 발급할 수 없어요.",
                "The developer API is not activated yet, so keys cannot be issued.",
              )}
      </p>
      <Link
        to={DEVELOPER_API_KEY_DEEP_LINK}
        className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-fg hover:text-accent"
      >
        {bt("개발자 API 키 발급 상태 보기", "View developer API key issuance")}
      </Link>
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
