/**
 * Fresh Ideas 패킷·시드 ↔ 회차 기획(Undo 사본 반영) / Story Living Spec 제안 큐 / Plotr 대본 아틀리에 / 편집기 콘티 양방향 핸드오프 배너.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { FreshIdeasReviewFeedbackSignal } from "../fresh-ideas/fresh-ideas-lenses-engine";
import type { SerializedArcBiblePack } from "../fresh-ideas/fresh-ideas-series-arc-and-sharpen";
import type { FreshIdeasStorySeedPayload } from "../fresh-ideas/fresh-ideas-story-seed-bridge";
import type { FreshIdeasThreeCutStoryboardPacket } from "../fresh-ideas/fresh-ideas-storyboard-seed-packet";
import {
  applyFreshIdeasSeedToProjectPlanning,
  applySerializedArcBibleToProjectPlanning,
  applyThreeCutPacketToProjectBeats,
  freshIdeasEditorHandoffHref,
  handoffFreshIdeasScriptToEditor,
  undoFreshIdeasPlanningApply,
  type FreshIdeasPlanningUndoToken,
} from "./fresh-ideas-planning-apply-bridge";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import { readStudioProjectPlanning, type StudioProjectPlanningState } from "./studio-planning-store";
import type { PlotrDocumentState } from "./plotr/plotr-types";
import { loadPlotrDocumentSync, savePlotrDocument } from "./plotr/plotr-device-store";
import {
  buildLivingSpecProposalsFromStorySeed,
  buildLivingSpecProposalsFromStoryboardPacket,
  buildPlotrDocumentFromFreshIdeas,
  type FreshIdeasLivingSpecProposalBatch,
} from "./studio-fresh-ideas-living-spec-bridge";

export interface StudioFreshIdeasPlanningHandoffBarProps {
  readonly projectId: string;
  readonly targetPlan: EpisodePlanWithSynopsis | undefined;
  readonly bibleCharacters: readonly { readonly id: string; readonly name: string }[];
  readonly bibleLocations: readonly { readonly id: string; readonly name: string }[];
  readonly storySeedNotice: FreshIdeasStorySeedPayload | null;
  readonly storyboardPacketNotice: FreshIdeasThreeCutStoryboardPacket | null;
  readonly seriesArcNotice?: SerializedArcBiblePack | null;
  readonly seedAppliedBannerKo: string | null;
  readonly activeBindingSource: "plotr-atelier" | "living-spec" | "empty";
  readonly activeCutCount: number;
  readonly reviewFeedback?: FreshIdeasReviewFeedbackSignal | null;
  readonly onSavePlan: (plan: EpisodePlanWithSynopsis) => boolean;
  readonly onReplacePlanningState: (next: StudioProjectPlanningState) => void;
  readonly onSetBannerMessage: (msg: string) => void;
  readonly onEnqueueLivingSpecBatch: (batch: FreshIdeasLivingSpecProposalBatch) => void;
  readonly onPlotrAtelierSynced: (doc: PlotrDocumentState) => void;
}

const ACTION_BTN_PRIMARY =
  "inline-flex min-h-11 shrink-0 items-center rounded-lg border border-accent bg-card px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-panel motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const ACTION_BTN_SECONDARY =
  "inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function StudioFreshIdeasPlanningHandoffBar({
  projectId,
  targetPlan,
  bibleCharacters,
  bibleLocations,
  storySeedNotice,
  storyboardPacketNotice,
  seriesArcNotice = null,
  seedAppliedBannerKo,
  activeBindingSource,
  activeCutCount,
  reviewFeedback = null,
  onSavePlan,
  onReplacePlanningState,
  onSetBannerMessage,
  onEnqueueLivingSpecBatch,
  onPlotrAtelierSynced,
}: StudioFreshIdeasPlanningHandoffBarProps) {
  const t = useBilingual("StudioProjectStoryPlanning.handoff");
  const [planningApplyUndo, setPlanningApplyUndo] = useState<FreshIdeasPlanningUndoToken | null>(null);

  const [atelierSavingProjectId, setAtelierSavingProjectId] = useState<string | null>(null);
  const atelierSaveRef = useRef<symbol | null>(null);
  const atelierSaving = atelierSavingProjectId === projectId;

  useLayoutEffect(() => () => { atelierSaveRef.current = null; }, [projectId]);

  const openAtelier = async (
    source: { seedPayload: FreshIdeasStorySeedPayload } | { packet: FreshIdeasThreeCutStoryboardPacket },
  ) => {
    if (atelierSaveRef.current) return;
    const attempt = Symbol();
    atelierSaveRef.current = attempt;
    setAtelierSavingProjectId(projectId);
    try {
      const nextDoc = buildPlotrDocumentFromFreshIdeas({
        baseDocument: loadPlotrDocumentSync(projectId),
        episodeId: targetPlan?.episodeId,
        ...source,
      });
      if (nextDoc.cuts.length === 0) {
        onSetBannerMessage(t("넘길 컷이 없어요. 콘티를 먼저 확인해 주세요.", "There are no panels to send. Check the storyboard first."));
        return;
      }
      const result = await savePlotrDocument(nextDoc);
      if (atelierSaveRef.current !== attempt) return;
      onPlotrAtelierSynced(result.document);
      onSetBannerMessage(result.savedToDevice
        ? t(`대본·컷 아틀리에에 ${result.document.cuts.length}컷을 연결했어요.`, `Sent ${result.document.cuts.length} panels to the atelier.`)
        : t("아틀리에를 열었지만 기기 저장은 확인하지 못했어요.", "Opened the atelier, but device storage was not confirmed."));
    } catch {
      if (atelierSaveRef.current === attempt) {
        onSetBannerMessage(t("아틀리에에 저장하지 못했어요. 원본은 그대로예요.", "Could not save to the atelier. The original is unchanged."));
      }
    } finally {
        if (atelierSaveRef.current === attempt) {
        atelierSaveRef.current = null;
        setAtelierSavingProjectId(null);
      }
    }
  };

  const hasAnyBanner =
    Boolean(storySeedNotice) ||
    Boolean(storyboardPacketNotice) ||
    Boolean(seriesArcNotice) ||
    activeBindingSource !== "empty" ||
    Boolean(reviewFeedback);

  if (!hasAnyBanner) return null;

  const bridgeOptions = {
    episodeNumber: targetPlan?.episodeNumber ?? 1,
    locationNameKo: bibleLocations[0]?.name,
    actorNames: bibleCharacters.slice(0, 2).map((c) => c.name),
  };

  const baseReverseLabelKo =
    activeBindingSource === "plotr-atelier"
      ? `대본·컷 아틀리에 실측 ${activeCutCount}컷이 Fresh Ideas 워크벤치에 실시간 연결됨`
      : activeBindingSource === "living-spec"
        ? `리빙 스펙 승인 컷 ${activeCutCount}컷이 Fresh Ideas 워크벤치에 실시간 연결됨`
        : null;
  const reverseLabelKo = reviewFeedback
    ? [baseReverseLabelKo, `6관점 검수 ${reviewFeedback.openFindingCount}건 사각지대 역피드백 연결됨`]
        .filter(Boolean)
        .join(" · ")
    : baseReverseLabelKo;

  const handleUndoApply = () => {
    if (!planningApplyUndo) return;
    const restored = undoFreshIdeasPlanningApply(window.localStorage, planningApplyUndo, window);
    if (restored) onReplacePlanningState(restored);
    setPlanningApplyUndo(null);
    onSetBannerMessage("방금 반영한 리믹스 시드·컷 사본을 이전 상태로 되돌렸어요.");
  };

  return (
    <div className="mt-4 space-y-3">
      {reverseLabelKo ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="story-planning-bidirectional-sync-status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs text-fg-2 [word-break:keep-all]"
        >
          <span className="font-medium text-fg">{reverseLabelKo}</span>
          <span className="font-mono text-xs tabular-nums text-good">양방향 실측 동기화 활성</span>
        </div>
      ) : null}

      {storySeedNotice ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="story-planning-fresh-ideas-seed-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-raised px-4 py-3 text-xs text-fg [word-break:keep-all]"
        >
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-fg">{storySeedNotice.summaryKo}</p>
            <p className="mt-1 text-fg-2">
              회차 목표 초안: {storySeedNotice.livingSpecSeed.goalKo} ·{" "}
              <span className="font-mono tabular-nums">{storySeedNotice.cutSeed.cuts.length}컷</span> · 출처{" "}
              <span className="font-mono tabular-nums">{storySeedNotice.cutSeed.preservedUrls.length}건</span>
            </p>
            {seedAppliedBannerKo ? (
              <p data-testid="story-planning-fresh-ideas-apply-notice" className="mt-1 font-mono text-xs text-good">
                {seedAppliedBannerKo}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="story-planning-apply-fresh-ideas-seed-btn"
              onClick={() => {
                const applied = applyFreshIdeasSeedToProjectPlanning({
                  storage: window.localStorage,
                  projectId,
                  episodeId: targetPlan?.episodeId,
                  payload: storySeedNotice,
                  eventTarget: window,
                });
                if (applied.nextPlanning) onReplacePlanningState(applied.nextPlanning);
                setPlanningApplyUndo(applied.undoToken);
                onSetBannerMessage(applied.undoToken.summaryKo);
              }}
              className={ACTION_BTN_PRIMARY}
            >
              {t("회차 기획·컷 목록·리빙 스펙에 사본 반영", "Apply seed copy to episode, beats & living spec")}
            </button>
            <button
              type="button"
              data-testid="story-planning-enqueue-seed-living-spec-btn"
              onClick={() => {
                const batch = buildLivingSpecProposalsFromStorySeed(storySeedNotice, bridgeOptions);
                onEnqueueLivingSpecBatch(batch);
                onSetBannerMessage(batch.summaryKo);
              }}
              className={ACTION_BTN_SECONDARY}
            >
              {t("리빙 스펙 제안 큐에 등록", "Queue in Living Spec")}
            </button>
            <button
              type="button"
              data-testid="story-planning-send-seed-atelier-btn"
              disabled={atelierSaving}
              onClick={() => void openAtelier({ seedPayload: storySeedNotice })}
              className={ACTION_BTN_SECONDARY}
            >
              {t("대본·컷 아틀리에로 열기", "Open in Script & Cut Atelier")}
            </button>
            <a
              data-testid="story-planning-open-editor-handoff-link"
              href={freshIdeasEditorHandoffHref(projectId)}
              onClick={() =>
                handoffFreshIdeasScriptToEditor(
                  window.sessionStorage,
                  projectId,
                  storySeedNotice.cutSeed.scriptText,
                  { sourceLabelKo: `${storySeedNotice.sourceTitle} (${storySeedNotice.lensLabelKo})` },
                )
              }
              className={ACTION_BTN_SECONDARY}
            >
              {t("편집기 콘티로 열기", "Open in comic storyboard editor")}
            </a>
            {planningApplyUndo ? (
              <button type="button" data-testid="story-planning-undo-fresh-seed-btn" onClick={handleUndoApply} className={ACTION_BTN_SECONDARY}>
                {t("방금 반영 되돌리기", "Undo last remix apply")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {storyboardPacketNotice ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="story-planning-storyboard-packet-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-4 py-2.5 text-xs text-fg-2 [word-break:keep-all]"
        >
          <div className="min-w-0 flex-1">
            <strong className="text-fg">{storyboardPacketNotice.summaryKo}</strong> ·{" "}
            <span className="font-mono tabular-nums">{storyboardPacketNotice.packetId}</span> (
            {storyboardPacketNotice.cuts.map((c) => c.cameraShotCode).join(" → ")})
            {seedAppliedBannerKo ? <p className="mt-1 font-mono text-xs text-good">{seedAppliedBannerKo}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="story-planning-apply-storyboard-packet-btn"
              onClick={() => {
                const token = applyThreeCutPacketToProjectBeats({
                  storage: window.localStorage,
                  projectId,
                  episodeId: targetPlan?.episodeId,
                  packet: storyboardPacketNotice,
                  eventTarget: window,
                });
                const refreshed = readStudioProjectPlanning(window.localStorage, projectId);
                if (refreshed) {
                  onReplacePlanningState(refreshed);
                } else if (targetPlan) {
                  const cutTurningPoints = storyboardPacketNotice.cuts.map(
                    (c) => `${c.cutNumber}컷(${c.cameraShotCode}·${c.beatRoleKo}): ${c.dialogueDraftKo}`,
                  );
                  const nextSynopsis = targetPlan.synopsis?.trim()
                    ? `${targetPlan.synopsis.trim()}\n\n${storyboardPacketNotice.scriptText}`
                    : storyboardPacketNotice.scriptText;
                  onSavePlan({
                    ...targetPlan,
                    turningPoints: [...targetPlan.turningPoints, ...cutTurningPoints].slice(0, 8),
                    synopsis: nextSynopsis,
                  });
                }
                setPlanningApplyUndo(token);
                onSetBannerMessage(token.summaryKo);
              }}
              className={ACTION_BTN_PRIMARY}
            >
              {t("콘티 전환점·컷 목록에 사본 반영", "Apply storyboard beats to episode & beats")}
            </button>
            <button
              type="button"
              data-testid="story-planning-enqueue-packet-living-spec-btn"
              onClick={() => {
                const batch = buildLivingSpecProposalsFromStoryboardPacket(storyboardPacketNotice, bridgeOptions);
                onEnqueueLivingSpecBatch(batch);
                onSetBannerMessage(batch.summaryKo);
              }}
              className={ACTION_BTN_SECONDARY}
            >
              {t("리빙 스펙 제안 큐에 등록", "Queue in Living Spec")}
            </button>
            <button
              type="button"
              data-testid="story-planning-send-packet-atelier-btn"
              disabled={atelierSaving}
              onClick={() => void openAtelier({ packet: storyboardPacketNotice })}
              className={ACTION_BTN_SECONDARY}
            >
              {t("대본·컷 아틀리에로 열기", "Open in Script & Cut Atelier")}
            </button>
            <a
              data-testid="story-planning-open-packet-editor-link"
              href={freshIdeasEditorHandoffHref(projectId)}
              onClick={() =>
                handoffFreshIdeasScriptToEditor(
                  window.sessionStorage,
                  projectId,
                  storyboardPacketNotice.scriptText,
                  {
                    packetId: storyboardPacketNotice.packetId,
                    sourceLabelKo: `${storyboardPacketNotice.sourceTitleKo} (${storyboardPacketNotice.lensIndexTag})`,
                    cutCountOption: storyboardPacketNotice.cutCountOption,
                  },
                )
              }
              className={ACTION_BTN_SECONDARY}
            >
              {t("편집기 콘티로 열기", "Open in comic storyboard editor")}
            </a>
            {planningApplyUndo && !storySeedNotice ? (
              <button type="button" data-testid="story-planning-undo-fresh-seed-btn" onClick={handleUndoApply} className={ACTION_BTN_SECONDARY}>
                {t("방금 반영 되돌리기", "Undo last remix apply")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {seriesArcNotice ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="story-planning-series-arc-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-raised px-4 py-3 text-xs text-fg [word-break:keep-all]"
        >
          <div className="min-w-0 flex-1">
            <strong className="text-fg">{seriesArcNotice.summaryBadgeKo}</strong> ·{" "}
            <span>{seriesArcNotice.episodes.map((ep) => ep.episodeTitleKo).join(" → ")}</span>
            {seedAppliedBannerKo ? (
              <p data-testid="story-planning-series-arc-apply-notice" className="mt-1 font-mono text-xs text-good">
                {seedAppliedBannerKo}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="story-planning-apply-series-arc-btn"
              onClick={() => {
                const applied = applySerializedArcBibleToProjectPlanning({
                  storage: window.localStorage,
                  projectId,
                  arcPack: seriesArcNotice,
                  eventTarget: window,
                });
                onReplacePlanningState(applied.nextPlanning);
                setPlanningApplyUndo(applied.undoToken);
                onSetBannerMessage(applied.undoToken.summaryKo);
              }}
              className={ACTION_BTN_PRIMARY}
            >
              {t("시즌 전 회차 기획·컷 목록에 사본 반영", "Apply full-season arc to episodes & beats")}
            </button>
            <a
              data-testid="story-planning-open-arc-editor-link"
              href={freshIdeasEditorHandoffHref(projectId)}
              onClick={() =>
                handoffFreshIdeasScriptToEditor(
                  window.sessionStorage,
                  projectId,
                  seriesArcNotice.combinedScriptTextKo,
                  {
                    packetId: `series-arc-${projectId}-${seriesArcNotice.partCount}ep`,
                    sourceLabelKo: `${seriesArcNotice.partCount}부작 연재 아크 통합 콘티`,
                    cutCountOption: seriesArcNotice.cutCountPerEpisode,
                  },
                )
              }
              className={ACTION_BTN_SECONDARY}
            >
              {t("통합 대본 편집기 콘티로 열기", "Open combined arc script in editor")}
            </a>
            {planningApplyUndo && !storySeedNotice && !storyboardPacketNotice ? (
              <button type="button" data-testid="story-planning-undo-fresh-seed-btn" onClick={handleUndoApply} className={ACTION_BTN_SECONDARY}>
                {t("방금 반영 되돌리기", "Undo last remix apply")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
