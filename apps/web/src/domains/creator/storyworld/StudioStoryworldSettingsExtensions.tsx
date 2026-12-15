/**
 * 스토리월드 설정 관리 보조 패널 모음 — 교차참조 연결 지도와 변경 영향 알림을 지연 장착한다.
 */
import { useMemo, useState } from "react";

import {
  StoryBibleCrosslinkPanel,
  type StoryBibleCreatableKind,
} from "../StoryBibleCrosslinkPanel";
import {
  StudioSettingChangeImpactBadge,
  StudioSettingChangeImpactPanel,
} from "../StudioSettingChangeImpactPanel";
import type { StoryBibleDocument, StoryBibleEntity } from "../planning/story-bible-crosslink-model";
import {
  acknowledgeAllStudioSettingChanges,
  acknowledgeStudioSettingChange,
  adaptStudioContinuityStateToImpactSceneRef,
  buildStudioSettingChangeNotices,
  type StudioSettingChangeReferenceSources,
} from "../workspace/setting-change-impact";
import type { StudioStoryBible } from "../planning/story-bible";
import type { StoryworldProject } from "./studio-storyworld-causality";
import {
  addStoryworldFact,
  addStoryworldScene,
  type StoryworldEditableKind,
} from "./studio-storyworld-editing";
import { projectStoryworldToStudioProjectStory } from "./studio-storyworld-project-projection";

export interface StudioStoryworldSettingsCrosslinkSectionProps {
  readonly project: StoryworldProject;
  readonly onChange: (next: StoryworldProject) => void;
  readonly onFocusElement: (kind: StoryworldEditableKind, id: string) => void;
}

export function StudioStoryworldSettingsCrosslinkSection({
  project,
  onChange,
  onFocusElement,
}: StudioStoryworldSettingsCrosslinkSectionProps) {
  const { entities, documents, kindById } = useMemo(() => {
    const nextEntities: StoryBibleEntity[] = [];
    const nextDocuments: StoryBibleDocument[] = [];
    const nextKindById = new Map<string, StoryworldEditableKind>();

    for (const character of project.characters) {
      nextEntities.push({
        id: character.id,
        kind: "character",
        name: character.name,
        aliases: [...(character.aliases ?? []), ...(character.tags ?? [])],
      });
      nextKindById.set(character.id, "character");
      const body = [character.goal ?? "", character.description ?? "", ...(character.tags ?? [])]
        .filter(Boolean)
        .join("\n");
      if (body) {
        nextDocuments.push({
          id: `doc:character:${character.id}`,
          title: character.name,
          kindLabel: "캐릭터",
          body,
          ownerEntityId: character.id,
        });
      }
    }

    for (const fact of project.facts) {
      nextEntities.push({
        id: fact.id,
        kind: "term",
        name: fact.label,
        aliases: [],
      });
      nextKindById.set(fact.id, "fact");
      const body = [fact.label, fact.description ?? "", fact.subjectId].filter(Boolean).join("\n");
      if (body) {
        nextDocuments.push({
          id: `doc:fact:${fact.id}`,
          title: fact.label,
          kindLabel: "사실",
          body,
          ownerEntityId: fact.id,
        });
      }
    }

    for (const scene of project.scenes) {
      nextEntities.push({
        id: scene.id,
        kind: "scene",
        name: scene.title,
        aliases: scene.locationId ? [scene.locationId] : [],
      });
      nextKindById.set(scene.id, "scene");
      const body = [
        scene.title,
        scene.description ?? "",
        scene.source?.excerpt ?? "",
        scene.locationId ?? "",
      ]
        .filter(Boolean)
        .join("\n");
      if (body) {
        nextDocuments.push({
          id: `doc:scene:${scene.id}`,
          title: `${scene.order}화 · ${scene.title}`,
          kindLabel: "장면",
          body,
          ownerEntityId: scene.id,
        });
      }
    }

    return { entities: nextEntities, documents: nextDocuments, kindById: nextKindById };
  }, [project]);

  const handleSelectEntity = (entityId: string) => {
    const kind = kindById.get(entityId);
    if (kind) onFocusElement(kind, entityId);
  };

  const handleCreateEntry = (name: string, kind: StoryBibleCreatableKind) => {
    const added =
      kind === "scene"
        ? addStoryworldScene(project, name)
        : addStoryworldFact(project, name);
    onChange(added.project);
    onFocusElement(kind === "scene" ? "scene" : "fact", added.id);
  };

  return (
    <StoryBibleCrosslinkPanel
      entities={entities}
      documents={documents}
      onSelectEntity={handleSelectEntity}
      onCreateEntry={handleCreateEntry}
    />
  );
}

export interface StudioStoryworldChangeImpactSectionProps {
  readonly project: StoryworldProject;
  readonly baselineBible: StudioStoryBible;
  readonly onSelectScene: (sceneId: string) => void;
}

export function StudioStoryworldChangeImpactSection({
  project,
  baselineBible,
  onSelectScene,
}: StudioStoryworldChangeImpactSectionProps) {
  const [acknowledgedIds, setAcknowledgedIds] = useState<readonly string[]>([]);

  const notices = useMemo(() => {
    const current = projectStoryworldToStudioProjectStory(
      project,
      project.id || "storyworld-project",
    );
    const sources: StudioSettingChangeReferenceSources = {
      episodeScenes: current.states.map((state) =>
        adaptStudioContinuityStateToImpactSceneRef(state, {
          episode: state.sequence,
          episodeLabel: `${state.sequence}장면`,
        }),
      ),
      assetUses: [],
      foreshadows: [],
    };
    return buildStudioSettingChangeNotices(baselineBible, current.bible, sources);
  }, [baselineBible, project]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          현재 편집 중인 설정을 최초 불러온 상태와 비교해 영향받는 장면을 확인해요.
        </p>
        <StudioSettingChangeImpactBadge
          notices={notices}
          acknowledgedIds={acknowledgedIds}
        />
      </div>
      <StudioSettingChangeImpactPanel
        notices={notices}
        acknowledgedIds={acknowledgedIds}
        onAcknowledge={(noticeId) =>
          setAcknowledgedIds((prev) => acknowledgeStudioSettingChange(notices, prev, noticeId))
        }
        onAcknowledgeAll={() =>
          setAcknowledgedIds((prev) => acknowledgeAllStudioSettingChanges(notices, prev))
        }
        onSelectScene={onSelectScene}
      />
    </div>
  );
}
