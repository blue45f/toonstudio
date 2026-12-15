/**
 * 스토리월드 개요용 바이블 문서(피치 · 시즌 아크 · 연속성 DB) 지연 장착 래퍼.
 */
import { useMemo, useState } from "react";

import { StudioBibleDocumentsPanel } from "../StudioBibleDocumentsPanel";
import {
  createBibleDocumentStamp,
  createContinuityDbBibleTemplate,
  createPitchBibleTemplate,
  createSeasonArcBibleTemplate,
  type StudioBibleDocument,
  type StudioBibleDocumentPurpose,
} from "../workspace/bible-documents";
import type { StoryworldProject } from "./studio-storyworld-causality";
import { projectStoryworldToStudioProjectStory } from "./studio-storyworld-project-projection";

export interface StudioStoryworldBibleDocumentsSectionProps {
  readonly project: StoryworldProject;
}

export function StudioStoryworldBibleDocumentsSection({
  project,
}: StudioStoryworldBibleDocumentsSectionProps) {
  const [createdDocs, setCreatedDocs] = useState<readonly StudioBibleDocument[]>([]);

  const baseDocs = useMemo<readonly StudioBibleDocument[]>(() => {
    const stamp = createBibleDocumentStamp({ documentVersion: 1, seasonLabel: "시즌 1" });
    const projected = projectStoryworldToStudioProjectStory(
      project,
      project.id || "storyworld-project",
    );
    const pitch = {
      ...createPitchBibleTemplate({
        id: `${project.id || "storyworld"}:pitch`,
        title: `${project.title} 피치 문서`,
        stamp,
      }),
      logline: project.title,
      synopsis: `${project.characters.length}명의 인물과 ${project.scenes.length}개 장면으로 구성된 세계관`,
    };
    const seasonArc = createSeasonArcBibleTemplate({
      id: `${project.id || "storyworld"}:season-arc`,
      title: `${project.title} 시즌 아크`,
      stamp,
      characters: project.characters.map((character) => ({
        id: character.id,
        name: character.name,
      })),
    });
    const continuityDb = createContinuityDbBibleTemplate({
      id: `${project.id || "storyworld"}:continuity-db`,
      title: `${project.title} 설정 검수 DB`,
      stamp,
      facts: projected.bible.facts,
    });
    return [pitch, seasonArc, continuityDb];
  }, [project]);

  const documents = useMemo(
    () => [...baseDocs, ...createdDocs],
    [baseDocs, createdDocs],
  );

  const handleCreateFromTemplate = (purpose: StudioBibleDocumentPurpose) => {
    const stamp = createBibleDocumentStamp({
      documentVersion: createdDocs.length + 2,
      seasonLabel: "시즌 1",
    });
    const id = `${project.id || "storyworld"}:${purpose}:${createdDocs.length + 1}`;
    const nextDoc: StudioBibleDocument =
      purpose === "pitch"
        ? createPitchBibleTemplate({ id, title: `${project.title} 새 피치 초안`, stamp })
        : purpose === "season-arc"
          ? createSeasonArcBibleTemplate({
              id,
              title: `${project.title} 새 시즌 아크`,
              stamp,
              characters: project.characters.map((c) => ({ id: c.id, name: c.name })),
            })
          : createContinuityDbBibleTemplate({
              id,
              title: `${project.title} 새 설정 검수 DB`,
              stamp,
            });
    setCreatedDocs((prev) => [...prev, nextDoc]);
  };

  return (
    <StudioBibleDocumentsPanel
      documents={documents}
      onCreateFromTemplate={handleCreateFromTemplate}
    />
  );
}
