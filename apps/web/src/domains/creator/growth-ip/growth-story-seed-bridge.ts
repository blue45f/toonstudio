/**
 * Growth & IP Studio ↔ Fresh Ideas 비파괴 반영 및 되돌리기 브리지.
 *
 * `SocialShareSection`에서 생성된 스토리 컷 시드(`FreshIdeasStorySeedPayload`) 및
 * 3·4컷 콘티 패킷(`FreshIdeasThreeCutStoryboardPacket`)을 기존 `CreatorGrowthIpState`의
 * 원작 회차(`novelChapters`), 웹툰 각색 플랜(`adaptationEpisodes`), 보이스 리허설 대사(`voiceDialogues`)에
 * 원본 덮어쓰기 없이 사본으로 반영하고 1클릭 원자 복원(Undo)을 지원한다.
 */

import type { SerializedArcBiblePack } from "../fresh-ideas/fresh-ideas-series-arc-and-sharpen";
import type { FreshIdeasStorySeedPayload } from "../fresh-ideas/fresh-ideas-story-seed-bridge";
import type { FreshIdeasThreeCutStoryboardPacket } from "../fresh-ideas/fresh-ideas-storyboard-seed-packet";
import {
  createWebtoonAdaptationPlan,
  type CreatorGrowthIpState,
  type VoiceDialogue,
  type WebNovelChapter,
} from "./creator-growth-ip-model";

export interface GrowthFreshIdeasUndoSnapshot {
  readonly previousState: CreatorGrowthIpState;
  readonly summaryKo: string;
}

export function applyFreshIdeasSeedToGrowthIpState(
  current: CreatorGrowthIpState,
  payload: FreshIdeasStorySeedPayload,
): {
  readonly nextState: CreatorGrowthIpState;
  readonly undoSnapshot: GrowthFreshIdeasUndoSnapshot;
} {
  const previousState = structuredClone(current);
  const nextEpisodeNum = Math.max(1, current.adaptationEpisodes.length + 1);
  const chapterId = `remix-seed-${Date.now().toString(36)}-${current.novelChapters.length + 1}`;
  const patch = payload.livingSpecSeed.episodePlanPatch;

  const addedChapter: WebNovelChapter = {
    id: chapterId,
    title: `[리믹스 시드] ${payload.lensLabelKo}`,
    summary: `${patch.goal} / 핵심 갈등: ${patch.coreConflict}`,
    wordCount: Math.max(300, payload.clipboardTextKo.length),
    status: "draft",
  };

  const nextChapters = [...current.novelChapters, addedChapter].slice(-500);
  const nextAdaptations = createWebtoonAdaptationPlan(nextChapters, 2);

  const addedDialogues: VoiceDialogue[] = payload.cutSeed.cuts.map((cut, index) => ({
    id: `remix-vd-${chapterId}-${index + 1}`,
    episode: nextEpisodeNum,
    panel: cut.cutNumber ?? index + 1,
    speaker: cut.speakerKo ?? "내레이션",
    text: cut.dialogueLineKo,
    locale: "ko-KR",
  }));

  const nextSynopsis = {
    ...current.synopsis,
    logline: current.synopsis.logline.trim()
      ? current.synopsis.logline
      : patch.logline,
    premise: current.synopsis.premise.trim()
      ? `${current.synopsis.premise.trim()}\n[리믹스 시드] ${payload.livingSpecSeed.goalKo}`
      : payload.livingSpecSeed.goalKo,
  };

  const nextState: CreatorGrowthIpState = {
    ...current,
    synopsis: nextSynopsis,
    novelChapters: nextChapters,
    adaptationEpisodes: nextAdaptations,
    voiceDialogues: [...current.voiceDialogues, ...addedDialogues].slice(-1000),
  };

  return Object.freeze({
    nextState,
    undoSnapshot: Object.freeze({
      previousState,
      summaryKo: `성장·IP 작업대에 리믹스 회차 1건과 보이스 리허설 대사 ${addedDialogues.length}컷을 사본으로 반영했어요.`,
    }),
  });
}

export function applyStoryboardPacketToGrowthIpState(
  current: CreatorGrowthIpState,
  packet: FreshIdeasThreeCutStoryboardPacket,
): {
  readonly nextState: CreatorGrowthIpState;
  readonly undoSnapshot: GrowthFreshIdeasUndoSnapshot;
} {
  const previousState = structuredClone(current);
  const nextEpisodeNum = Math.max(1, current.adaptationEpisodes.length || 1);

  const addedDialogues: VoiceDialogue[] = packet.cuts.map((cut) => ({
    id: `packet-vd-${packet.packetId}-${cut.cutNumber}`,
    episode: nextEpisodeNum,
    panel: cut.cutNumber,
    speaker: cut.speakerKo ?? "내레이션",
    text: cut.dialogueDraftKo,
    locale: "ko-KR",
  }));

  const dedupedExisting = current.voiceDialogues.filter(
    (item) => !addedDialogues.some((added) => added.id === item.id),
  );

  const nextState: CreatorGrowthIpState = {
    ...current,
    voiceDialogues: [...dedupedExisting, ...addedDialogues].slice(-1000),
  };

  return Object.freeze({
    nextState,
    undoSnapshot: Object.freeze({
      previousState,
      summaryKo: `${packet.cutCountOption}컷 콘티 패킷 대사를 보이스 리허설 대사 목록(${addedDialogues.length}건)에 사본 추가했어요.`,
    }),
  });
}

export function applySerializedArcBibleToGrowthIpState(
  current: CreatorGrowthIpState,
  arcPack: SerializedArcBiblePack,
): {
  readonly nextState: CreatorGrowthIpState;
  readonly undoSnapshot: GrowthFreshIdeasUndoSnapshot;
} {
  const previousState = structuredClone(current);
  const stamp = Date.now().toString(36);
  const baseEpisodeNum = Math.max(1, current.adaptationEpisodes.length + 1);

  const addedChapters: WebNovelChapter[] = arcPack.episodes.map((ep) => ({
    id: `arc-ch-${stamp}-${ep.partNumber}`,
    title: `[연재 아크 ${ep.partNumber}화] ${ep.episodeTitleKo}`,
    summary: `[${ep.lensIndexTag} · ${ep.lensLabelKo}] ${ep.continuityBridgeKo}`,
    wordCount: Math.max(300, ep.packet.scriptText.length),
    status: "draft",
  }));

  const nextChapters = [...current.novelChapters, ...addedChapters].slice(-500);
  const nextAdaptations = createWebtoonAdaptationPlan(nextChapters, 2);

  const addedDialogues: VoiceDialogue[] = arcPack.episodes.flatMap((ep, epIdx) =>
    ep.packet.cuts.map((cut) => ({
      id: `arc-vd-${stamp}-ep${ep.partNumber}-c${cut.cutNumber}`,
      episode: baseEpisodeNum + epIdx,
      panel: cut.cutNumber,
      speaker: cut.speakerKo ?? "내레이션",
      text: cut.dialogueDraftKo,
      locale: "ko-KR",
    })),
  );

  const arcPremiseNote = `[${arcPack.partCount}부작 연재 아크] ${arcPack.summaryBadgeKo}`;
  const nextSynopsis = {
    ...current.synopsis,
    premise: current.synopsis.premise.trim()
      ? `${current.synopsis.premise.trim()}\n${arcPremiseNote}`
      : arcPremiseNote,
  };

  const nextState: CreatorGrowthIpState = {
    ...current,
    synopsis: nextSynopsis,
    novelChapters: nextChapters,
    adaptationEpisodes: nextAdaptations,
    voiceDialogues: [...current.voiceDialogues, ...addedDialogues].slice(-1000),
  };

  return Object.freeze({
    nextState,
    undoSnapshot: Object.freeze({
      previousState,
      summaryKo: `성장·IP 작업대에 ${arcPack.partCount}부작 연재 회차(${addedChapters.length}건)와 보이스 리허설 대사 ${addedDialogues.length}컷을 사본으로 반영했어요.`,
    }),
  });
}
