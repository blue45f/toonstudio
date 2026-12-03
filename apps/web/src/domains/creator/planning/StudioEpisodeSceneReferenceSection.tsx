/**
 * 회차 기획 화면용 장면 설정 참조 지연 장착 래퍼.
 *
 * 회차 줄거리·등장 캐릭터를 바탕으로 관련 세계관 설정을 도출해
 * StudioSceneSettingReferencePanel에 전달한다.
 */
import { useMemo } from "react";

import type { StudioStoryBible } from "../studio-story-bible";
import type { StudioStoryBeat } from "../studio-storyboard-planner";
import { StudioSceneSettingReferencePanel } from "./StudioSceneSettingReferencePanel";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import {
  deriveSceneSettingReference,
  sceneReferenceInputFromBeats,
  type SceneSettingReferenceInput,
} from "./studio-scene-setting-reference";
import { emptyWorldLore, type StudioWorldLore } from "./studio-world-lore";
import { readStudioWorldLore } from "./studio-world-lore-store";

export interface StudioEpisodeSceneReferenceSectionProps {
  readonly projectId: string;
  readonly plan: EpisodePlanWithSynopsis;
  readonly beats?: readonly StudioStoryBeat[];
  readonly bible?: StudioStoryBible | null;
  readonly lore?: StudioWorldLore | null;
  readonly loreHubHref?: string;
}

function readStoredLore(projectId: string): StudioWorldLore | null {
  if (typeof window === "undefined") return null;
  try {
    return readStudioWorldLore(window.localStorage, projectId);
  } catch {
    return null;
  }
}

export function StudioEpisodeSceneReferenceSection({
  projectId,
  plan,
  beats,
  bible = null,
  lore,
  loreHubHref,
}: StudioEpisodeSceneReferenceSectionProps) {
  const effectiveLore = useMemo(
    () => lore ?? readStoredLore(projectId) ?? emptyWorldLore(projectId),
    [lore, projectId],
  );

  const reference = useMemo(() => {
    const fromBeats = beats && beats.length > 0 ? sceneReferenceInputFromBeats(beats) : null;
    const texts = [
      plan.title,
      plan.logline,
      plan.goal ?? "",
      plan.synopsis ?? "",
      ...plan.turningPoints,
      plan.cliffhanger,
      ...(fromBeats?.texts ?? []),
    ].filter((text) => text.trim().length > 0);
    const characterIds = [
      ...new Set([...(plan.characterRefs ?? []), ...(fromBeats?.characterIds ?? [])]),
    ];
    const input: SceneSettingReferenceInput = {
      sceneId: fromBeats?.sceneId || plan.episodeId,
      locationId: fromBeats?.locationId ?? null,
      characterIds,
      texts,
    };
    return deriveSceneSettingReference(input, bible, effectiveLore);
  }, [beats, bible, effectiveLore, plan]);

  return (
    <div className="space-y-2">
      <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
        이 회차 줄거리와 등장 캐릭터에 연결된 설정만 모아 보여줘요. 아래 ‘설정’ 버튼을 누르면 참조 패널이 펼쳐져요.
      </p>
      <StudioSceneSettingReferencePanel
        reference={reference}
        hasAnyLoreEntries={effectiveLore.entries.length > 0}
        loreHubHref={loreHubHref}
        defaultCollapsed
      />
    </div>
  );
}
