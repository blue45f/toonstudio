import {
  AUTO_CHECK_ACTION_LABELS,
  AUTO_CHECK_CATEGORY_LABELS,
  type AutoCheckLoopResult,
} from "./auto-check-loop";

/** 문제 컷 목록과 다음 행동. 재생성은 후보 표시까지만 한다. */
export function StudioAutoCheckLoopSection({ result }: { readonly result: AutoCheckLoopResult }) {
  return (
    <section aria-label="자동 검사 문제 컷" className="mt-4 rounded-xl border border-line bg-card/40 p-3">
      <h3 className="text-sm font-bold text-fg">문제 컷과 다음 행동</h3>
      <p className="mt-0.5 text-xs leading-relaxed text-fg-3 break-keep">
        실행한 검사: {result.checksRun.map((c) => AUTO_CHECK_CATEGORY_LABELS[c]).join(" · ") || "없음"}
        {result.checksNotRun.length > 0
          ? ` · 실행하지 않은 검사: ${result.checksNotRun.map((c) => AUTO_CHECK_CATEGORY_LABELS[c]).join(" · ")}`
          : ""}
      </p>
      {result.problemCuts.length === 0 ? (
        <p className="mt-2 text-sm text-fg-2">실행한 검사에서 문제 컷이 없어요.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {result.problemCuts.map((cut) => (
            <li key={cut.key} className="rounded-lg border border-line bg-panel p-3">
              <p className="text-sm font-semibold text-fg">
                {cut.label}
                <span className="ml-2 text-xs font-normal text-fg-3">
                  오류 {cut.errorCount} · 경고 {cut.warningCount}
                </span>
              </p>
              <p className="mt-1 text-xs leading-relaxed text-fg-2 break-keep">{cut.messages.join(" ")}</p>
              <p className="mt-2 flex flex-wrap gap-1.5">
                {cut.actions.map((action) => (
                  <span key={action} className="rounded-full border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-2">
                    {AUTO_CHECK_ACTION_LABELS[action]}
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      )}
      {result.regenerationCandidates.length > 0 ? (
        <p className="mt-2 text-xs leading-relaxed text-fg-3 break-keep">
          재생성 후보 {result.regenerationCandidates.length}곳은 표시만 해요. 실제 재생성은 생성 화면에서 비용을 확인하고 승인한 뒤 실행해요.
        </p>
      ) : null}
    </section>
  );
}
