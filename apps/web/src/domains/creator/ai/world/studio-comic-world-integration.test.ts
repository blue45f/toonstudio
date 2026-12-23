// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../../planning/__tests__/planning-device-database";
import { useApp } from "@/shared/lib/store";
import { layoutScenarioPanels } from "../../workspace/scenario-layout";
import { computeStudioScenarioDraftRelayout } from "../../cuttoon-edit/studio-host-canvas-element-helpers";
import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "../studio-ai-comic-director-session";
import { createStudioAiComicDirectorApiClient } from "../studio-ai-comic-director-api";
import { prepareDirectorEditorReturn, restoreDirectorEditorReturn } from "../studio-director-editor-return";
import type { StudioAiComicComposerHandoff } from "../studio-ai-comic-composer-handoff";
import { writeDirectorDeviceDraft } from "../studio-director-device-draft";
import { createStudioComicPlaceSnapshot, studioComicWorldScenePatch } from "./studio-comic-world-scene";
import { browserStudioComicWorldStore, emptyStudioComicWorldLocalSnapshot } from "./studio-comic-world-store";
import { prepareStudioComicWorldImageRequest } from "./studio-comic-world-image-request";
import { worldDocument, worldPlace } from "./studio-comic-world-test-support";

beforeEach(() => { useApp.setState({ userId: null, authGeneration: 0, sessionToken: null }); vi.stubGlobal("crypto", webcrypto); history.replaceState({}, "", "/studio/canvas"); });
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); });

async function manuscript(referenceImage: string | null = null) {
  const document = { ...worldDocument, places: [{ ...worldPlace, referenceImage }] };
  await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot(null), document }, 0, () => true);
  const snapshot = await createStudioComicPlaceSnapshot({ ownerId: null, revision: 1, document }, worldPlace.id);
  const scene = layoutScenarioPanels([], 800, 1200, [{ imagePrompt: "원작자가 쓴 비 오는 선착장", dialogue: "하린: 기다려!" }]).panels[0];
  if (!scene) throw new Error("컷 생성 실패");
  return createStudioAiComicDirectorSession({ id: "world-manuscript", title: "항구의 첫 회차", scenes: [{ ...scene, ...studioComicWorldScenePatch(scene, snapshot) }],
    worldSelection: { version: 1, ownerId: null, places: [{ id: worldPlace.id, instanceId: worldPlace.instanceId }], ruleIds: ["sun"] } });
}

it("장소 snapshot이 기기 저장·실제 편집기 인계·재배치·서버 payload 왕복에 보존된다", async () => {
  const session = await manuscript();
  const saved = JSON.stringify(session);
  await writeDirectorDeviceDraft(session.id, null, saved, null);
  const href = prepareDirectorEditorReturn(session, "/studio/canvas");
  if (!href) throw new Error("인계 주소 실패");
  history.replaceState({}, "", href);
  const listener = vi.fn<(value: StudioAiComicComposerHandoff) => void>();
  const stop = restoreDirectorEditorReturn(listener);
  await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce()); stop();
  expect(listener.mock.calls[0]?.[0].scenes[0]?.worldPlaceSnapshot).toEqual(session.scenes[0]?.worldPlaceSnapshot);
  expect(listener.mock.calls[0]?.[0].comicContext?.worldSelection).toEqual(session.worldSelection);
  const relayout = computeStudioScenarioDraftRelayout({ items: session.scenes, target: "current-page", elements: [], canvasWidth: 720, canvasHeight: 1200 });
  expect(relayout.items[0]?.worldPlaceSnapshot).toEqual(session.scenes[0]?.worldPlaceSnapshot);
  const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => Response.json({ ...JSON.parse(String(init?.body)), revision: 2 }));
  const response = await createStudioAiComicDirectorApiClient({ fetchImpl }).createSession(session);
  expect(response).toMatchObject({ ok: true, data: { scenes: [{ worldPlaceSnapshot: session.scenes[0]?.worldPlaceSnapshot }] } });
});

it("손상된 장소 metadata를 버리고 외부에 보낼 원문만 살려내지 않는다", async () => {
  const session = await manuscript();
  const corrupted = { ...session, scenes: session.scenes.map(scene => ({ ...scene, worldPlaceSnapshot: { ...scene.worldPlaceSnapshot, referenceImageDigest: "not-a-digest" } })) };
  expect(hydrateStudioAiComicDirectorSession(corrupted)).toBeNull();
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ session: { id: session.id, revision: 1, payload: corrupted } }));
  expect(await createStudioAiComicDirectorApiClient({ fetchImpl }).getSession(session.id)).toMatchObject({ ok: false, code: "parse_error" });
});

it("선택 필드가 없던 원고는 기존 장소 snapshot만 복원하고 계정 전체 규칙을 보내지 않는다", async () => {
  const current = await manuscript();
  const { worldSelection: _selection, ...legacy } = current;
  const session = hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify(legacy)));
  if (!session?.scenes[0]) throw new Error("구형 원고 복원 실패");
  const panel = session.scenes[0];
  const original = JSON.stringify(panel);
  const request = await prepareStudioComicWorldImageRequest({ panel, references: [], referenceLimit: 1,
    signal: new AbortController().signal, comicContext: { deviceSession: { id: session.id, actorId: null, workId: null, remixSourceWorkId: null } } });
  expect(request.panel.imagePrompt).toContain("푸른 지붕과 낮은 선착장");
  expect(request.panel.imagePrompt).not.toContain("태양은 둘이다.");
  expect(JSON.stringify(panel)).toBe(original);
  expect(session.worldSelection).toBeUndefined();
});

it("실제 장소 참조와 최신 규칙은 요청에만 더하고 원고는 보존하며 참조 한도를 강제한다", async () => {
  const session = await manuscript("data:image/png;base64,aGVsbG8=");
  const panel = session.scenes[0];
  if (!panel) throw new Error("컷 누락");
  const original = JSON.stringify(panel);
  const input = { panel, signal: new AbortController().signal, references: [], referenceLimit: 1,
    comicContext: { deviceSession: { id: session.id, actorId: null, workId: null, remixSourceWorkId: null }, worldSelection: session.worldSelection } };
  const result = await prepareStudioComicWorldImageRequest(input);
  expect(result.panel.imagePrompt).toContain("태양은 둘이다.");
  expect(result.panel.imagePrompt.match(/<studio-world-place>/gu)).toHaveLength(1);
  expect(result.references).toMatchObject([{ role: "location", dataUrl: "data:image/png;base64,aGVsbG8=" }]);
  expect(JSON.stringify(panel)).toBe(original);
  const previewCharacterReference = { referenceId: "previous-panel", role: "character" as const, dataUrl: "data:image/png;base64,cHJldmlvdXM=" };
  expect((await prepareStudioComicWorldImageRequest({ ...input, previewCharacterReference, referenceLimit: 2 })).references.map(reference => reference.role)).toEqual(["character", "location"]);
  await expect(prepareStudioComicWorldImageRequest({ ...input, previewCharacterReference })).rejects.toThrow("참조를 생략하지 않았어요");
  await expect(prepareStudioComicWorldImageRequest({ ...input, referenceLimit: 0 })).rejects.toThrow("받을 이미지 연결");
  await expect(prepareStudioComicWorldImageRequest({ ...input, references: [{ referenceId: "hero", role: "character", dataUrl: "data:image/png;base64,aGVsbG8=" }] })).rejects.toThrow("참조를 생략하지 않았어요");
});

it("구형 바이블 장소가 있는 원고를 복원하고 계정 자료실의 장소로 간주하지 않는다", async () => {
  const original = "기존 역의 원고";
  const savedPrompt = `${original}\n\n[TOONSTUDIO_WORLD_PLACE]\n원본 장소 설정\n[/TOONSTUDIO_WORLD_PLACE]`;
  const panel = layoutScenarioPanels([], 800, 1200, [{ imagePrompt: savedPrompt, dialogue: "대사는 그대로" }]).panels[0];
  if (!panel) throw new Error("컷 누락");
  const legacyPlace = {
    version: 1, placeId: worldPlace.id, placeVersion: "v1", bibleRevision: 2, name: "기존 역",
    description: "원본 장소 설정", contextRules: [], worldRules: [], referenceAssetIds: [],
    rightsStatus: "allowed", canSendToExternalProvider: true,
  };
  const draft = createStudioAiComicDirectorSession({ id: "legacy-world-manuscript", title: "기존 원고", scenes: [panel] });
  const saved = { ...draft, scenes: [{ ...panel, worldPlaceSnapshot: legacyPlace }] };
  const restored = hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify(saved)));
  const restoredPanel = restored?.scenes[0];
  expect(restoredPanel?.worldPlaceSnapshot).toEqual(legacyPlace);
  if (!restoredPanel) throw new Error("기존 원고를 복원하지 못했습니다.");

  const fetchSpy = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchSpy);
  const image = await prepareStudioComicWorldImageRequest({
    panel: restoredPanel, signal: new AbortController().signal, references: [], referenceLimit: 1,
  });
  expect(image.panel).toBe(restoredPanel);
  expect(image.worldReferenceIds).toEqual([]);
  expect(image.references).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(studioComicWorldScenePatch(restoredPanel, null)).toMatchObject({ imagePrompt: original, worldPlaceSnapshot: undefined });
  expect(restoredPanel.imagePrompt).toBe(savedPrompt);
  expect(hydrateStudioAiComicDirectorSession({
    ...draft,
    scenes: [{ ...panel, worldPlaceSnapshot: { ...legacyPlace, ownerId: null } }],
  })).toBeNull();
});
