// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CharacterAuthoringAuthority } from "../character-platform/application/character-authoring-authority";
import { fixtureDocument } from "../character-platform/project/character-project.test-fixture";
import { createDefaultStudioVrmSceneDocument } from "../contracts/studio-vrm-scene-document";
import { STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT } from "../studio-local-database-ownership";
import { CharacterAssetLibraryControls, type CharacterAssetLibraryActions } from "./CharacterAssetLibraryControls";
import { StudioCharacterShaper } from "./StudioCharacterShaper";
import type { StudioVrmPoserProps } from "../vrm/StudioVrmPoserTypes";

const fixture = (() => {
  const modelId = "test-model";
  const assets = ["A", "B"].map((name, index) => ({
    name, modelId, documentId: `character:00000000-0000-4000-8000-00000000000${index + 1}`,
  }));
  const saveNow = vi.fn<() => Promise<boolean>>(() => Promise.resolve(true));
  const storage = { error: null as string | null };
  const authorities = new Map(assets.map((asset) => {
    const authority = new CharacterAuthoringAuthority({ ...fixtureDocument(modelId), documentId: asset.documentId });
    return [asset.documentId, {
      hydrated: true, saveNow, authority, snapshot: authority.getSnapshot(),
      get persistenceError() { return storage.error; },
    }] as const;
  }));
  const host = { activeModelId: modelId, libraryEntries: [{ id: modelId, name: "기본 모델", source: "sample" }] };
  return { modelId, assets, saveNow, storage, authorities, host, capture: vi.fn<(props: StudioVrmPoserProps) => void>() };
})();

// 3D 지원 검사는 전용 가드 시험에서 다룬다. 이 시험은 지원되는 환경의 실제 편집 계약을 확인한다.
vi.mock("./character-shaper-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-shaper-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

vi.mock("../vrm/useStudioVrmPoserController", () => ({
  useStudioVrmPoserController: (props: StudioVrmPoserProps) => { fixture.capture(props); return fixture.host; },
}));
vi.mock("./useCharacterShaperBinding", () => ({ useCharacterShaperBinding: () => ({}) }));
vi.mock("../character-platform/ui/use-character-platform-workbench", () => ({
  useCharacterPlatformWorkbench: (_host: unknown, _binding: unknown, options: { documentId: string }) =>
    ({ authoring: fixture.authorities.get(options.documentId), binding: {} }),
}));
vi.mock("../character-platform/ui/use-character-authoring-inputs", () => ({ useCharacterAuthoringInputs: (h: unknown) => h }));
vi.mock("../character-platform/ui/CharacterPlatformWorkbench", () => ({ CharacterPlatformWorkbench: () => null }));
vi.mock("../character-platform/thumbnail/character-runtime-thumbnail-store", () => ({ CharacterRuntimeThumbnailRecorder: () => null }));
vi.mock("../character-platform/document/character-document-v3-repository", () => ({
  getCharacterDocumentV3Repository: () => ({
    load: async (id: string) => fixture.authorities.get(id)?.authority.getSnapshot().document ?? null,
  }),
}));
vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: () => ({
    get: async (key: string) => key === "characters" ? JSON.stringify(fixture.assets) : null,
  }) }),
}));
vi.mock("./StudioCharacterShaperDialog", () => ({
  StudioCharacterShaperDialog: ({ assets }: { assets: CharacterAssetLibraryActions }) =>
    <CharacterAssetLibraryControls assets={assets} disabled={false} query="" />,
}));

afterEach(() => { cleanup(); fixture.storage.error = null; });

it("같은 모델의 A 저장·B 선택 중에 도착하는 캡처를 거절하고 B의 새 캡처만 배치한다", async () => {
  const [first, second] = fixture.assets;
  if (!first || !second) throw new Error("캐릭터 두 개가 필요합니다.");
  const scene = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
    characterDocumentId: first.documentId,
  };
  const pending = Promise.withResolvers<boolean>();
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  const cut = (pngDataUrl: string) => ({
    pngDataUrl, scene, width: 32, height: 32, displayWidth: 32, displayHeight: 32,
  });
  render(<StudioCharacterShaper open initialScene={scene} onInsert={place} onClose={() => undefined} />);
  const selectB = await screen.findByRole("button", { name: second.name });
  const selectA = screen.getByRole("button", { name: first.name });
  expect(selectA.getAttribute("aria-pressed")).toBe("true");
  expect(selectB.getAttribute("aria-pressed")).toBe("false");
  const captureA = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!captureA) throw new Error("A 캡처 콜백 누락");
  fixture.saveNow.mockReturnValueOnce(pending.promise);
  fireEvent.click(selectB);
  expect(selectB).toHaveProperty("disabled", true);
  expect(selectA.getAttribute("aria-pressed")).toBe("true");
  expect(await captureA(cut("data:image/png;base64,QQ=="))).toBe(false);
  await act(async () => { pending.resolve(true); });
  await waitFor(() => expect(selectB.getAttribute("aria-pressed")).toBe("true"));
  expect(selectB).toHaveProperty("disabled", false);
  expect(selectA.getAttribute("aria-pressed")).toBe("false");
  expect(await captureA(cut("data:image/png;base64,QQ=="))).toBe(false);
  expect(place).not.toHaveBeenCalled();

  const captureB = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!captureB) throw new Error("B 캡처 콜백 누락");
  const result = cut("data:image/png;base64,Qg==");
  expect(await captureB(result)).toBe(true);
  expect(place).toHaveBeenCalledTimes(1);
  expect(place).toHaveBeenCalledWith({ ...result, scene: { ...scene, characterDocumentId: second.documentId } });
});

it("같은 컷에서 저장소가 잠기면 원본 저장을 안내하고 원고를 갱신하지 않는다", async () => {
  const asset = fixture.assets[0];
  if (!asset) throw new Error("캐릭터 자산이 필요합니다.");
  const scene = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
    characterDocumentId: asset.documentId,
  };
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  fixture.storage.error = STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT;
  render(<StudioCharacterShaper open initialScene={scene} onInsert={place} onClose={() => undefined} />);
  await screen.findByRole("button", { name: asset.name });
  const insert = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!insert) throw new Error("캡처 콜백이 필요합니다.");
  fixture.saveNow.mockResolvedValueOnce(false);
  await expect(insert({ scene, pngDataUrl: "data:image/png;base64,QQ==", width: 32, height: 32 }))
    .rejects.toThrow("캐릭터 원본을 저장하지 못해");
  expect(place).not.toHaveBeenCalled();
});
