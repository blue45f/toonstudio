import { vi } from "vitest";

import { parseStudioWorkspaceRoute } from "../../project/workspace-route";
import type { StudioAiGeneratedAssetProvenance } from "../../ai/studio-ai-generated-asset-model";
import type { El } from "../../studio-element-model";
import type { CharacterImageEditHost } from "./character-image-edit-plan";

export const SOURCE_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yCVgAAAAASUVORK5CYII=";
export const RESULT_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
export const EDIT_PROVENANCE: StudioAiGeneratedAssetProvenance = {
  action: "edited", provider: "images.example.test", model: "fixture-image-model", transport: "byok",
  promptVersion: 1, createdAt: "2026-12-10T00:00:00.000Z",
};

type CharacterImageLayer = Extract<El, { type: "image" }>;

export function characterImageFixture(overrides: Partial<CharacterImageLayer> = {}): CharacterImageLayer {
  return {
    id: "character-a", type: "image", name: "주인공", src: SOURCE_PNG,
    x: 20, y: 30, width: 200, height: 300, rotation: 0, ...overrides,
  };
}

export function characterEditHostFixture(overrides: Partial<CharacterImageEditHost> = {}): CharacterImageEditHost {
  const studioRoute = parseStudioWorkspaceRoute({ pathname: "/studio/canvas" });
  if (!studioRoute.valid) throw new Error("테스트 Studio 경로를 확인해 주세요.");
  const image = characterImageFixture();
  return {
    studioAuthUserId: "owner-a", saveIntentScope: { ownerId: "owner-a", documentKey: "draft-a" }, studioRoute,
    studioRevisionProjectGenerationRef: { current: 1 }, currentPageId: "page-a", currentPageIdRef: { current: "page-a" },
    selected: image, elements: [image], groups: [], masterEditMode: false, activeSurfaceReviewLocked: false,
    pageEditLocked: false, collaborationDocumentLocked: false, collaborationDocumentUnavailable: false,
    sourceHydrationPending: false, workHydrationFailed: false, saving: false,
    commit: vi.fn<CharacterImageEditHost["commit"]>(() => true),
    patchEl: vi.fn<CharacterImageEditHost["patchEl"]>(() => true),
    resetPixelSelectionHistoryState: vi.fn<CharacterImageEditHost["resetPixelSelectionHistoryState"]>(),
    ...overrides,
  };
}
