/**
 * StudioBg3dCrossLabsDraftsDisclosure.tsx
 *
 * BG3D Verify AI 5-Lens 요약과 `buildAllFiveCrossLabsFullDrafts` 완성 초안 내보내기를
 * 단일 점진적 공개(`<details>`) 서랍에 담아 상단 통합 `<StudioFreshIdeasV2WorkbenchCard>`와의
 * 중복 5-Lens 그리드 누적을 해소한다.
 */
import { Copy, FileText } from "lucide-react";
import { useMemo, useState } from "react";

import {
  BRUSH_LAB_MEASUREMENT_PENDING_TAG,
  CHARACTER_LAB_MEASUREMENT_PENDING_TAG,
} from "../character-platform/sculpt-workspace/character-lab-cross-labs-telemetry";
import type {
  BlenderSceneVerifyAiReport,
  FreshIdeaLensId,
  FreshIdeaLensRemix,
} from "./studio-bg3d-five-lens-verify-ai";
import { buildAllFiveCrossLabsFullDrafts } from "./studio-cross-labs-5-lens-drafts";
import type { CrossLabsUnifiedProductionReport } from "./studio-cross-labs-production-bridge";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioBg3dCrossLabsDraftsDisclosureProps {
  readonly disabled?: boolean;
  readonly verifyAiReport: BlenderSceneVerifyAiReport;
  readonly activeLensRemix: FreshIdeaLensRemix;
  readonly crossLabsReport: CrossLabsUnifiedProductionReport | null;
  readonly characterLabMeasured: boolean;
  readonly brushLabMeasured: boolean;
  readonly onSelectLensId: (lensId: FreshIdeaLensId) => void;
  readonly onSelectFreshIdeaLens?: (lensId: FreshIdeaLensId, pitchKo: string) => void;
  readonly onStatusChange?: (summaryKo: string) => void;
}

export function StudioBg3dCrossLabsDraftsDisclosure({
  disabled = false,
  verifyAiReport,
  activeLensRemix,
  crossLabsReport,
  characterLabMeasured,
  brushLabMeasured,
  onSelectLensId,
  onSelectFreshIdeaLens,
  onStatusChange,
}: StudioBg3dCrossLabsDraftsDisclosureProps) {
  const [exportNoticeKo, setExportNoticeKo] = useState<string>("");

  const expandedDrafts = useMemo(
    () => (crossLabsReport ? buildAllFiveCrossLabsFullDrafts(crossLabsReport) : null),
    [crossLabsReport],
  );

  const activeExpandedDraft = useMemo(
    () =>
      expandedDrafts?.find((draft) => draft.id === activeLensRemix.id) ??
      expandedDrafts?.[0] ??
      null,
    [expandedDrafts, activeLensRemix.id],
  );

  const handleCopyFullDrafts = async () => {
    if (!expandedDrafts) return;
    const markdown = expandedDrafts
      .map((draft) =>
        [
          `## ${draft.badgeKo} (${draft.channelFormatKo})`,
          `### ${draft.headlineKo}`,
          ...draft.bodyParagraphsKo,
          `핵심 요약: ${draft.keyTakeawayKo}`,
        ].join("\n\n"),
      )
      .join("\n\n---\n\n");

    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(markdown);
        copied = true;
      }
    } catch {
      copied = false;
    }
    const msg = `5-Lens 통합 원고 초안 ${expandedDrafts.length}종 준비 완료 (${markdown.length}자${copied ? " · 클립보드 복사됨" : ""})`;
    setExportNoticeKo(msg);
    onStatusChange?.(msg);
  };

  return (
    <details
      data-testid="bg3d-blender-verify-ai-lenses-disclosure"
      className="rounded-xl border border-line bg-card text-xs text-fg [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold text-fg hover:text-accent">
        <span className="inline-flex items-center gap-2">
          <FileText size={15} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
          <span>BG3D Verify AI 5-Lens 요약 · 통합 원고 초안 내보내기</span>
        </span>
        <span className="rounded-md border border-line bg-raised px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2">
          {expandedDrafts
            ? `실측 연동 완료 · 초안 ${expandedDrafts.length}종`
            : "3대 랩스 실측 대기"}
        </span>
      </summary>

      <div className="flex flex-col gap-3 border-t border-line p-3">
        <p data-testid="bg3d-blender-remix-header" className="font-mono text-xs text-fg-3">
          {verifyAiReport.remixHeaderKo}
        </p>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
          {verifyAiReport.remixes.map((remix) => {
            const active = remix.id === activeLensRemix.id;
            return (
              <button
                key={remix.id}
                type="button"
                disabled={disabled}
                data-testid={`bg3d-blender-fresh-lens-${remix.id}`}
                onClick={() => {
                  onSelectLensId(remix.id);
                  onSelectFreshIdeaLens?.(remix.id, remix.pitchKo);
                  onStatusChange?.(`${remix.badgeKo}: ${remix.pitchKo}`);
                }}
                className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left ${
                  active
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-panel text-fg-2 hover:bg-raised"
                } ${MOTION_PRESS}`}
              >
                <span className="font-mono text-xs text-fg-3">{remix.badgeKo}</span>
                <span className="mt-0.5 line-clamp-1 text-xs">{remix.pitchKo}</span>
              </button>
            );
          })}
        </div>

        <div
          data-testid="bg3d-blender-fresh-lens-detail"
          className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 text-xs"
        >
          <div className="font-semibold text-fg">
            {activeLensRemix.badgeKo}: {activeLensRemix.lensTitle}
          </div>
          <p className="leading-5 text-fg-2">
            관점: {activeLensRemix.angleKo}
          </p>
          {activeLensRemix.actionableStepsKo ? (
            <ol className="list-inside list-decimal space-y-1 text-xs leading-5 text-fg-2">
              {activeLensRemix.actionableStepsKo.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          ) : null}
        </div>

        {activeExpandedDraft && expandedDrafts ? (
          <div
            data-testid="bg3d-cross-labs-5lens-draft-export"
            className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-fg">
                Cross-Labs 완성 초안 ({activeExpandedDraft.channelFormatKo})
              </span>
              <button
                type="button"
                disabled={disabled}
                data-testid="bg3d-cross-labs-copy-drafts-btn"
                onClick={() => void handleCopyFullDrafts()}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-card px-3 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_PRESS}`}
              >
                <Copy size={14} strokeWidth={1.5} aria-hidden />
                <span>5-Lens 통합 원고 초안 복사 ({expandedDrafts.length}종)</span>
              </button>
            </div>
            <div className="font-medium text-fg">{activeExpandedDraft.headlineKo}</div>
            {activeExpandedDraft.bodyParagraphsKo.map((paragraph, idx) => (
              <p key={idx} className="leading-5 text-fg-2">
                {paragraph}
              </p>
            ))}
            <p className="font-medium text-fg-2">
              핵심 요약: {activeExpandedDraft.keyTakeawayKo}
            </p>
            {exportNoticeKo ? (
              <p role="status" className="text-xs text-accent">
                {exportNoticeKo}
              </p>
            ) : null}
          </div>
        ) : (
          <div
            data-testid="bg3d-cross-labs-drafts-pending-notice"
            className="flex flex-col gap-1 rounded-xl border border-line bg-panel p-3 text-xs text-fg-2"
          >
            <span className="font-semibold text-fg">
              Cross-Labs 5-Lens 완성 초안 대기 중
            </span>
            <span>
              {!characterLabMeasured ? CHARACTER_LAB_MEASUREMENT_PENDING_TAG : "캐릭터 작업실 실측 연결됨"}
              {" · "}
              {!brushLabMeasured ? BRUSH_LAB_MEASUREMENT_PENDING_TAG : "브러시 랩 실측 연결됨"}
            </span>
          </div>
        )}
      </div>
    </details>
  );
}
