/**
 * StudioStoryboardCanvasBalloonPreview.tsx
 *
 * Mode A 콘티 패킷의 3대 프리뷰·주입 뷰:
 * 1) `cards`: 격자 카드 & 컷별 대사 인라인 편집(`45자` 실시간 미터)
 * 2) `scroll-375`: `375px` 모바일 세로 스크롤 리듬·광학 줄바꿈·여백(`px`) 시뮬레이터
 * 3) `canvas-layers`: `720px` 웹툰 캔버스 프레임·말풍선(`round`/`thought`/`shout`/`caption`) 레이어 배치도 및
 *    스토리 에디터 말풍선 레이어 1클릭 주입 예약(`stagePendingStudioScriptSeed`)
 */
import { useMemo, useState } from "react";
import { Copy, Download, GitMerge, Layers, LayoutGrid, Send, Smartphone } from "lucide-react";

import { stagePendingStudioScriptSeed } from "../lettering/studio-pending-script-seed";
import { seedPanelsFromScript } from "../lettering/studio-script-to-panels-seed";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  MAX_MOBILE_BALLOON_CHARS,
  type FreshIdeasThreeCutStoryboardPacket,
} from "./fresh-ideas-storyboard-seed-packet";
import {
  evaluateStoryboardScrollPreflight,
  wrapKoreanBalloonLinesOptical,
} from "./fresh-ideas-storyboard-scroll-preflight";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

type StoryboardPreviewMode = "cards" | "scroll-375" | "canvas-layers";

function countNonSpaceChars(text: string): number {
  return text.replace(/\s+/gu, "").length;
}

function downloadTextFileSafe(filename: string, content: string, mimeType: string): void {
  try {
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  } catch {
    // JSDOM 등 createObjectURL 미지원 환경 안전 폴백
  }
}

const BUBBLE_VARIANT_BADGE_KO: Readonly<Record<string, string>> = {
  round: "일반 타원 말풍선",
  thought: "속마음 구름 말풍선",
  shout: "외침 가시 말풍선",
  caption: "내레이션 사각 박스",
};

export interface StudioStoryboardCanvasBalloonPreviewProps {
  readonly disabled?: boolean;
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly privacyMaskEnabled?: boolean;
  readonly onUpdateStoryboardCutDialogue?: (cutNumber: number, nextDialogueKo: string) => void;
  readonly onCopyStoryboardScript?: (scriptText: string) => void;
}

export function StudioStoryboardCanvasBalloonPreview({
  disabled = false,
  packet,
  privacyMaskEnabled = false,
  onUpdateStoryboardCutDialogue,
  onCopyStoryboardScript,
}: StudioStoryboardCanvasBalloonPreviewProps) {
  const [viewMode, setViewMode] = useState<StoryboardPreviewMode>("cards");
  const [stageNoticeKo, setStageNoticeKo] = useState<string>("");

  const applyMask = (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text);

  const scrollPreflight = useMemo(
    () =>
      evaluateStoryboardScrollPreflight(
        packet,
        privacyMaskEnabled ? deidentifyInternalDraftText : (raw) => raw,
      ),
    [packet, privacyMaskEnabled],
  );

  // 인라인 편집된 최신 scriptText를 기준으로 실시간 720px 캔버스 프레임·말풍선 레이어를 재계산
  const liveCanvasSeed = useMemo(() => {
    const effectiveScript = privacyMaskEnabled
      ? deidentifyInternalDraftText(packet.scriptText)
      : packet.scriptText;
    return seedPanelsFromScript(effectiveScript, {
      pageIdPrefix: `conti-${packet.packetId}`,
      canvasWidth: 720,
      cutsPerPage: packet.cutCountOption,
    });
  }, [packet.cutCountOption, packet.packetId, packet.scriptText, privacyMaskEnabled]);

  const handleStageToStoryEditor = () => {
    const effectiveScript = applyMask(packet.scriptText);
    const staged = stagePendingStudioScriptSeed({
      packetId: packet.packetId,
      sourceLabelKo: `${packet.sourceTitleKo} (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
      scriptText: effectiveScript,
      cutCount: liveCanvasSeed.totalCutCount,
      dialogueCount: liveCanvasSeed.totalDialogueCount,
    });
    const msg = `스토리 에디터 주입 예약 완료 (${staged.cutCount}컷 프레임 · 말풍선 레이어 ${staged.dialogueCount}개)`;
    setStageNoticeKo(msg);
    onCopyStoryboardScript?.(effectiveScript);
  };

  const firstPage = liveCanvasSeed.pages[0];
  const frameElements = useMemo(
    () => (firstPage?.elements ?? []).filter((el) => el.type === "frame"),
    [firstPage],
  );
  const dialogueElements = useMemo(
    () => (firstPage?.elements ?? []).filter((el) => el.type !== "frame"),
    [firstPage],
  );

  return (
    <div
      data-testid="fresh-ideas-v3-storyboard-packet-preview"
      className="mt-1 flex flex-col gap-2.5 rounded-lg border border-accent/50 bg-card p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-fg">
            {packet.cutCountOption}컷 콘티 초안 패킷 · {packet.lensIndexTag} {packet.v3LensAngleKo} (
            {packet.generationModeLabelKo})
          </span>
          {packet.isHybrid4060 && (
            <span
              data-testid="fresh-ideas-v3-hybrid-splice-badge"
              className="inline-flex items-center gap-1 rounded border border-accent/50 bg-raised px-2 py-0.5 font-mono text-[11px] text-fg"
            >
              <GitMerge size={12} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
              <span>40/60 컷 접합</span>
            </span>
          )}
          <span
            data-testid="fresh-ideas-mode-a-scroll-summary"
            className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-[11px] tabular-nums text-fg-2"
          >
            {scrollPreflight.summaryBadgeKo}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
          <span
            data-testid="fresh-ideas-v3-mobile-legibility-badge"
            className={packet.allCutsMobileLegible ? "text-good" : "text-warn"}
          >
            {packet.allCutsMobileLegible ? "모바일 45자 이내 적정" : "말풍선 길이 점검"}
          </span>
          <button
            type="button"
            disabled={disabled}
            data-testid="fresh-ideas-mode-a-download-sheet-btn"
            onClick={() => {
              downloadTextFileSafe(
                `conti-preflight-${packet.packetId}.md`,
                scrollPreflight.shootingSheetMarkdownKo,
                "text/markdown;charset=utf-8",
              );
              onCopyStoryboardScript?.(scrollPreflight.shootingSheetMarkdownKo);
            }}
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 font-sans text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <Download size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>연출표 .md 저장</span>
          </button>
          {onCopyStoryboardScript && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-v3-copy-script-btn"
              onClick={() => onCopyStoryboardScript(applyMask(packet.scriptText))}
              className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 font-sans text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
            >
              <Copy size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>콘티 대본 복사</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="콘티 프리뷰 모드 전환" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "cards"}
            disabled={disabled}
            data-testid="fresh-ideas-view-mode-cards"
            onClick={() => setViewMode("cards")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
              viewMode === "cards"
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-panel text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <LayoutGrid size={13} strokeWidth={1.5} aria-hidden />
            <span>격자·인라인 편집</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "scroll-375"}
            disabled={disabled}
            data-testid="fresh-ideas-mode-a-scroll-view-toggle"
            onClick={() => setViewMode("scroll-375")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
              viewMode === "scroll-375"
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-panel text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <Smartphone size={13} strokeWidth={1.5} aria-hidden />
            <span>375px 스크롤 프리플라이트</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "canvas-layers"}
            disabled={disabled}
            data-testid="fresh-ideas-view-mode-canvas-layers"
            onClick={() => setViewMode("canvas-layers")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
              viewMode === "canvas-layers"
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-panel text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <Layers size={13} strokeWidth={1.5} aria-hidden />
            <span>720px 캔버스 말풍선 레이어 ({dialogueElements.length}개)</span>
          </button>
        </div>

        <button
          type="button"
          disabled={disabled}
          data-testid="fresh-ideas-stage-canvas-seed-btn"
          onClick={handleStageToStoryEditor}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg hover:bg-panel ${MOTION_BTN}`}
        >
          <Send size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <span>스토리 에디터 말풍선 레이어로 주입 예약</span>
        </button>
      </div>

      {stageNoticeKo && (
        <p
          role="status"
          data-testid="fresh-ideas-stage-canvas-notice"
          className="rounded-lg border border-good/40 bg-good/10 px-3 py-1.5 font-mono text-[11px] text-good"
        >
          {stageNoticeKo}
        </p>
      )}

      {viewMode === "cards" && (
        <div
          className={`grid grid-cols-1 gap-2 ${
            packet.cutCountOption === 4 ? "sm:grid-cols-4" : "sm:grid-cols-3"
          }`}
        >
          {packet.cuts.map((cut) => {
            const nonSpaceCount = countNonSpaceChars(cut.dialogueDraftKo);
            const overLimit = nonSpaceCount > MAX_MOBILE_BALLOON_CHARS;
            return (
              <article
                key={cut.cutNumber}
                data-testid={`fresh-ideas-v3-storyboard-cut-${cut.cutNumber}`}
                className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel p-2.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-medium tabular-nums text-fg">
                    컷 {cut.cutNumber} · {cut.beatRoleKo}
                  </span>
                  <span
                    data-testid={`fresh-ideas-v3-cut-char-meter-${cut.cutNumber}`}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                      overLimit
                        ? "border-warn/50 bg-warn/10 text-warn"
                        : "border-line bg-card text-fg-2"
                    }`}
                  >
                    {cut.cameraShotCode} · {nonSpaceCount}/{MAX_MOBILE_BALLOON_CHARS}자
                  </span>
                </div>
                <p className="text-[11px] leading-4 text-fg-2">
                  <strong className="text-fg">구도:</strong> {cut.compositionKo}
                </p>
                {onUpdateStoryboardCutDialogue && !privacyMaskEnabled ? (
                  <label className="flex flex-col gap-1 text-[11px]">
                    <span className="font-medium text-fg-2">대사 초안:</span>
                    <input
                      type="text"
                      disabled={disabled}
                      aria-label={`컷 ${cut.cutNumber} 대사 초안`}
                      data-testid={`fresh-ideas-v3-cut-dialogue-input-${cut.cutNumber}`}
                      value={cut.dialogueDraftKo}
                      onChange={(e) => onUpdateStoryboardCutDialogue(cut.cutNumber, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
                    />
                  </label>
                ) : (
                  <p className="text-[11px] leading-4 text-fg">
                    <strong className="text-fg-2">대사 초안:</strong> {applyMask(cut.dialogueDraftKo)}
                  </p>
                )}
                <p className="text-[11px] leading-4 text-fg-3">
                  <strong className="text-fg-2">조명 힌트:</strong> {cut.lightingHintKo}
                </p>
              </article>
            );
          })}
        </div>
      )}

      {viewMode === "scroll-375" && (
        <div
          data-testid="fresh-ideas-mode-a-scroll-simulator"
          className="mx-auto flex w-full max-w-[375px] flex-col rounded-xl border border-line bg-panel p-3"
        >
          {scrollPreflight.items.map((item, idx) => {
            const sourceCut = packet.cuts[idx]!;
            return (
              <div key={item.cutNumber} className="flex flex-col">
                <article
                  data-testid={`fresh-ideas-scroll-cut-${item.cutNumber}`}
                  className="flex flex-col gap-2 rounded-lg border border-line bg-card p-3"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                    <span className="font-medium text-fg">
                      컷 {item.cutNumber} · {item.beatRoleKo} ({item.cameraShotCode})
                    </span>
                    <span className={item.safeZonePassed ? "text-good" : "text-warn"}>
                      말풍선 면적 {item.bubbleAreaRatioPct}%
                    </span>
                  </div>
                  <p className="text-[11px] leading-4 text-fg-3">{sourceCut.compositionKo}</p>
                  <div
                    data-testid={`fresh-ideas-optical-balloon-${item.cutNumber}`}
                    className="self-start whitespace-pre-line rounded-xl border border-accent/40 bg-raised px-3 py-2 text-xs leading-5 text-fg"
                  >
                    {item.opticalLinesKo.join("\n")}
                  </div>
                  <p className="font-mono text-[11px] text-fg-3">조명 · {sourceCut.lightingHintKo}</p>
                </article>
                <div
                  data-testid={`fresh-ideas-scroll-gutter-${item.cutNumber}`}
                  className="my-1.5 flex items-center justify-between rounded border border-dashed border-line px-2.5 py-1 font-mono text-[11px] tabular-nums text-fg-3"
                >
                  <span>
                    여백 {item.gutterAfterPx}px · {item.gutterReasonKo}
                  </span>
                  <span>체류 {item.dwellSeconds}초</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === "canvas-layers" && firstPage && (
        <div
          data-testid="fresh-ideas-canvas-balloon-preview"
          className="grid grid-cols-1 gap-3 lg:grid-cols-12"
        >
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-fg-3">
              <span className="font-medium text-fg">
                720 × {firstPage.canvasH}px 세로 원고 말풍선 레이어 와이어프레임
              </span>
              <span>
                프레임 {frameElements.length}개 · 말풍선·식자 {dialogueElements.length}개
              </span>
            </div>

            <div className="flex flex-col gap-3 rounded-lg border border-line bg-card p-3">
              {frameElements.map((frame, fIdx) => {
                const childDialogues = dialogueElements.filter((el) => el.frameId === frame.id);
                return (
                  <div
                    key={frame.id}
                    data-testid={`fresh-ideas-canvas-frame-${fIdx + 1}`}
                    className="relative flex min-h-36 flex-col justify-between gap-2 rounded-lg border-2 border-fg/25 bg-panel p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px] tabular-nums text-fg-3">
                      <span className="font-medium text-fg">{frame.name}</span>
                      <span>
                        ({frame.x}, {frame.y}) · {frame.width}×{frame.height}px
                      </span>
                    </div>

                    <div className="flex flex-col gap-2 py-1">
                      {childDialogues.map((dlg, dIdx) => {
                        const alignRight = (dlg.x ?? 0) > 220;
                        const variantKey = dlg.variant ?? "caption";
                        const variantLabel = BUBBLE_VARIANT_BADGE_KO[variantKey] ?? "식자 레이어";
                        const lines = wrapKoreanBalloonLinesOptical(dlg.text ?? "", 15);
                        return (
                          <div
                            key={dlg.id}
                            data-testid={`fresh-ideas-canvas-balloon-${fIdx + 1}-${dIdx + 1}`}
                            className={`flex max-w-[78%] flex-col gap-1 px-3 py-2 text-xs text-fg ${
                              alignRight ? "self-end" : "self-start"
                            } ${
                              variantKey === "caption"
                                ? "rounded-md border border-line bg-card"
                                : variantKey === "thought"
                                  ? "rounded-2xl border border-dashed border-accent bg-raised"
                                  : variantKey === "shout"
                                    ? "rounded-lg border-2 border-accent bg-raised font-medium"
                                    : "rounded-2xl border border-accent/60 bg-raised"
                            }`}
                          >
                            <span className="font-mono text-[10px] tabular-nums text-fg-3">
                              {dlg.name} · {variantLabel} ({dlg.x},{dlg.y})
                            </span>
                            <div className="whitespace-pre-line leading-4">{lines.join("\n")}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            data-testid="fresh-ideas-canvas-layer-tree"
            className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 lg:col-span-5"
          >
            <span className="text-xs font-medium text-fg">
              비파괴 캔버스 레이어 트리 &amp; 양방향 바인딩
            </span>
            <p className="text-[11px] leading-4 text-fg-3">
              스토리 에디터 주입 시 배경·작화 레이어와 분리된 독립 벡터 프레임·말풍선 레이어로 생성되며, 캔버스에서 대사를 수정해도 원본 `[컷 N]` 대본으로 역동기화돼요.
            </p>
            <ul className="space-y-1.5 font-mono text-[11px] tabular-nums">
              {liveCanvasSeed.bindings.map((binding) => (
                <li
                  key={binding.frameElementId}
                  className="rounded-lg border border-line bg-card px-2.5 py-2 text-fg-2"
                >
                  <div className="font-medium text-fg">
                    [Frame] 컷 {binding.cutNumber} ({binding.frameElementId})
                  </div>
                  {binding.dialogueBindings.map((db) => (
                    <div key={db.elementId} className="mt-1 pl-2 text-fg-3">
                      ↳ [{db.kind}] {db.speaker ?? "내레이션"} · {db.elementId}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
