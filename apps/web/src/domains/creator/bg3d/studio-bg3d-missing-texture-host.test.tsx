// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { Texture } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStudioBg3dMissingTextureHost, type StudioBg3dMissingTextureHostInput } from "./studio-bg3d-missing-texture-host";
import { decodeStudioBg3dRelinkTextureFile } from "./studio-bg3d-glb-missing-textures";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";

vi.mock("./studio-bg3d-editor-runtime-bindings", async () => ({
  ...await import("./studio-bg3d-model-material-variant"),
  studioBg3dModalOperationCoordinator: (await import("./studio-bg3d-modal-operation-coordinator")).studioBg3dModalOperationCoordinator,
}));
vi.mock("./studio-bg3d-glb-missing-textures", async importOriginal => ({
  ...await importOriginal<typeof import("./studio-bg3d-glb-missing-textures")>(), decodeStudioBg3dRelinkTextureFile: vi.fn(),
}));
beforeEach(() => vi.mocked(decodeStudioBg3dRelinkTextureFile).mockReset());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function fixture() {
  let blocked = false;
  const session = studioBg3dModalOperationCoordinator.beginSession();
  const load = vi.fn<StudioBg3dMissingTextureHostInput["ensureModelRootCached"]>().mockResolvedValue(undefined);
  const input: StudioBg3dMissingTextureHostInput = {
    modalAssetSessionRef: { current: session }, isModalAssetSessionCurrent: token => studioBg3dModalOperationCoordinator.isCurrent(token),
    customModels: [{ id: "instance", modelId: "stored", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }],
    selectedIds: new Set(), modelRootCacheRef: { current: new Map() }, materialBackend: "webgl", busy: false, isBlocked: () => blocked,
    ensureModelRootCached: load, setSelectedIds: vi.fn(), setRefTick: vi.fn(),
  };
  const hook = renderHook(useStudioBg3dMissingTextureHost, { initialProps: input });
  const relink = () => hook.result.current.onRelinkSlotFile("instance", "material-0:baseColor", "baseColor", "기본 색상", new File(["image"], "image.png", { type: "image/png" }));
  return { ...hook, input, load, relink, block: (value: boolean) => { blocked = value; } };
}

describe("누락 텍스처 복구와 돌리 줌의 소유권", () => {
  it("이미 잠긴 장면에서는 선택·대체 미리보기·비동기 복구를 시작하지 않는다", async () => {
    const f = fixture(); f.block(true);
    await act(async () => {
      f.result.current.onSelectInstance("instance"); f.result.current.onToggleFallbackPreview("instance", "material-0:baseColor");
      await f.relink(); await f.result.current.onRetryOriginalSource("stored", "모델");
    });
    expect(f.input.setSelectedIds).not.toHaveBeenCalled(); expect(f.result.current.overridesByInstanceId.size).toBe(0);
    expect(decodeStudioBg3dRelinkTextureFile).not.toHaveBeenCalled(); expect(f.load).not.toHaveBeenCalled(); expect(f.result.current.isWorking()).toBe(false);
  });
  it("재연결 대기 중에는 동기 작업 잠금이 켜지고 늦게 생긴 다른 잠금은 새 텍스처를 폐기한다", async () => {
    const f = fixture(), pending = Promise.withResolvers<Texture>(), texture = new Texture(); texture.userData.studioBg3dIsRelinkedTexture = true;
    const dispose = vi.spyOn(texture, "dispose"); vi.mocked(decodeStudioBg3dRelinkTextureFile).mockReturnValue(pending.promise);
    let operation: Promise<void> | undefined;
    act(() => { operation = f.relink(); expect(f.result.current.isWorking()).toBe(true); }); expect(f.result.current.busy).toBe(true);
    f.block(true); await act(async () => { pending.resolve(texture); await operation; });
    expect(dispose).toHaveBeenCalledOnce(); expect(f.result.current.overridesByInstanceId.size).toBe(0);
    expect(f.result.current.notice?.tone).not.toBe("success"); expect(f.result.current.isWorking()).toBe(false);
  });
  it("유효한 연결은 게시하지만 돌리 잠금 중 해제와 대체 전환은 기존 텍스처를 유지한다", async () => {
    const f = fixture(), texture = new Texture(); texture.userData.studioBg3dIsRelinkedTexture = true;
    const dispose = vi.spyOn(texture, "dispose"); vi.mocked(decodeStudioBg3dRelinkTextureFile).mockResolvedValue(texture);
    await act(f.relink); const before = f.result.current.overridesByInstanceId;
    expect(before.get("instance")?.["material-0:baseColor"]?.relinkedTexture).toBe(texture);
    f.block(true); act(() => { f.result.current.onClearSlotRelink("instance", "material-0:baseColor", "기본 색상"); f.result.current.onToggleFallbackPreview("instance", "material-0:baseColor"); });
    expect(f.result.current.overridesByInstanceId).toBe(before); expect(dispose).not.toHaveBeenCalled();
    f.block(false); act(() => f.result.current.onClearSlotRelink("instance", "material-0:baseColor", "기본 색상")); expect(dispose).toHaveBeenCalledOnce();
  });
  it("원본 재조회 대기 중 생긴 잠금은 로더의 게시 권한과 성공 안내를 취소한다", async () => {
    const f = fixture(), pending = Promise.withResolvers<void>(); f.load.mockReturnValue(pending.promise);
    let operation: Promise<void> | undefined;
    await act(async () => { operation = f.result.current.onRetryOriginalSource("stored", "모델"); await Promise.resolve(); });
    expect(f.result.current.isWorking()).toBe(true); expect(f.load).toHaveBeenCalledOnce();
    const current = f.load.mock.calls[0]?.[2]; expect(current?.()).toBe(true);
    f.block(true); expect(current?.()).toBe(false);
    await act(async () => { pending.resolve(); await operation; });
    expect(f.result.current.notice?.tone).toBe("error"); expect(f.result.current.isWorking()).toBe(false);
  });
});
