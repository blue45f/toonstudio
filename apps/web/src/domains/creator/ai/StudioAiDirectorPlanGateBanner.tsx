/**
 * AI 코믹 디렉터 "컷 연출" 단계의 사전 레이아웃 플랜 게이트, 화자-캐논 자동 매칭,
 * 직전 승인 컷 시각 앵커 체이닝 제어 스트립.
 */
import { Anchor, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import type { ReactElement } from "react";

import type {
  DirectorPreRenderPlanReport,
  PreviousCutVisualAnchor,
} from "./studio-ai-director-plan-gate";

export interface StudioAiDirectorPlanGateBannerProps {
  readonly report: DirectorPreRenderPlanReport;
  readonly previousCutAnchor: PreviousCutVisualAnchor | null;
  readonly previousCutAnchorEnabled: boolean;
  readonly onTogglePreviousCutAnchor: (next: boolean) => void;
  readonly onAutoBindMatchedCanon: () => void;
  readonly busy: boolean;
}

export function StudioAiDirectorPlanGateBanner({
  report,
  previousCutAnchor,
  previousCutAnchorEnabled,
  onTogglePreviousCutAnchor,
  onAutoBindMatchedCanon,
  busy,
}: StudioAiDirectorPlanGateBannerProps): ReactElement {
  const blocked = report.blockCount > 0;
  return (
    <section
      aria-label="사전 연출 레이아웃 검증 및 연속성 앵커"
      data-testid="director-pre-render-plan-gate"
      className="mt-3 space-y-2 rounded-xl border border-line bg-panel p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold [word-break:keep-all]">
          {blocked ? (
            <ShieldAlert size={15} className="shrink-0 text-bad" aria-hidden />
          ) : (
            <ShieldCheck size={15} className="shrink-0 text-good" aria-hidden />
          )}
          <span className={blocked ? "text-bad" : "text-fg"}>
            {blocked
              ? `사전 검증 차단 ${report.blockCount}건 · 해결 후 이미지를 생성할 수 있어요`
              : `사전 레이아웃 통과 · 평균 말풍선 여백 ${report.averageReserveDialogueRatio}% · 스크롤 여백 ${report.averageScrollGapPx}px`}
          </span>
        </div>
        <span className="font-mono text-xs text-fg-3 tabular-nums">
          plan #{report.planDigest}
        </span>
      </div>

      {report.blockingReasons.length > 0 ? (
        <ul className="space-y-1 text-xs text-bad" role="alert">
          {report.blockingReasons.map((reason) => (
            <li key={reason} className="rounded-lg border border-bad/30 bg-bad/10 px-2.5 py-1.5">
              {reason}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {report.unboundMatchedCanons.length > 0 ? (
          <button
            type="button"
            disabled={busy}
            data-testid="director-auto-bind-canon-btn"
            onClick={onAutoBindMatchedCanon}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3 text-xs font-semibold text-accent hover:bg-accent/15 disabled:opacity-45"
          >
            <Users size={14} aria-hidden />
            대본 화자 일치 캐논 {report.unboundMatchedCanons.length}컷 자동 바인딩
          </button>
        ) : null}

        {previousCutAnchor ? (
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg">
            <input
              type="checkbox"
              checked={previousCutAnchorEnabled}
              disabled={busy}
              data-testid="director-previous-cut-anchor-toggle"
              onChange={(event) => onTogglePreviousCutAnchor(event.target.checked)}
              className="size-4 accent-accent"
            />
            <Anchor size={13} className="text-accent" aria-hidden />
            <span>
              직전 {previousCutAnchor.sourceCutIndex + 1}컷 후보를 인접 컷 배경·시각 앵커로 연결
            </span>
          </label>
        ) : null}
      </div>
    </section>
  );
}
