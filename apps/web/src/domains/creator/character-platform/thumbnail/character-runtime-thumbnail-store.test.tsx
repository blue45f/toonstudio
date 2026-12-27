// @vitest-environment jsdom

import { poserTestHost, type PoserTestPorts } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import {
  Bone, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, PerspectiveCamera,
  Scene, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fixtureDocument } from "../project/character-project.test-fixture";
import { CharacterShaperSessionSettingsProvider } from "../sculpt-workspace/CharacterSculptSessionSettingsProvider";
import { DEFAULT_TOON_MATERIAL_SETTINGS } from "../sculpt-workspace/character-toon-material-uniforms";

import { CharacterRuntimeThumbnailRecorder, clearCharacterRuntimeThumbnails, useCharacterRuntimeThumbnail } from "./character-runtime-thumbnail-store";

import type { CharacterShaperBinding } from "../sculpt-workspace/character-sculpt-ui-contract";

const capture = vi.hoisted(() => ({
  read: vi.fn(), encode: vi.fn(), acquire: vi.fn(), releaseOperation: vi.fn(),
  lease: vi.fn(), release: vi.fn(), createUrl: vi.fn(), revokeUrl: vi.fn(), save: vi.fn(),
}));
vi.mock("../sculpt-workspace/studio-character-asset-library", () => ({ saveStudioCharacterPreview: capture.save }));
vi.mock("../../vrm/studio-vrm-raster-capture", () => ({
  captureStudioVrmPreviewRgba: capture.read,
  captureStudioVrmRgba: capture.read,
  encodeStudioVrmCapturePngBlob: capture.encode,
}));

function host(overrides: Pick<PoserTestPorts, "captureFullState" | "isCapturing"> = {}) {
  const root = new Group();
  const body = new Mesh(new BoxGeometry(0.8, 1.8, 0.36));
  body.position.y = 0.9;
  root.add(body);
  const scene = new Scene();
  scene.add(root);
  return {
    activeModelId: "model", status: "ready", avatarForgeState: { hair: { length: 0.5 } },
    vrm: { scene: root, meta: { metaVersion: "1" } },
    captureRef: { current: { gl: {}, scene, camera: new PerspectiveCamera() } },
    acquireVrmCaptureOperation: capture.acquire,
    releaseVrmCaptureOperation: capture.releaseOperation,
    acquireVrmCaptureHelperLease: capture.lease,
    ...overrides,
  };
}
const binding = { recipe: { slots: { eyes: "eyes:round" } } } as unknown as CharacterShaperBinding;
function Preview() { return <output>{useCharacterRuntimeThumbnail("eyes:round") ?? "empty"}</output>; }
function fixture(h: ReturnType<typeof host>, value = binding) {
  return <><CharacterRuntimeThumbnailRecorder h={poserTestHost(h)} binding={value} /><Preview /></>;
}
async function settleCapture() { await act(async () => { await vi.advanceTimersByTimeAsync(180); }); }

beforeEach(() => {
  vi.useFakeTimers();
  capture.read.mockReset().mockReturnValue(new Uint8ClampedArray(256 * 320 * 4).fill(255));
  capture.save.mockReset();
  capture.encode.mockReset().mockResolvedValue(new Blob(["png"]));
  capture.acquire.mockReset().mockReturnValue(true);
  capture.releaseOperation.mockReset();
  capture.lease.mockReset().mockReturnValue(capture.release);
  capture.release.mockReset();
  capture.createUrl.mockReset().mockReturnValue("blob:thumbnail");
  capture.revokeUrl.mockReset();
  vi.stubGlobal("URL", { createObjectURL: capture.createUrl, revokeObjectURL: capture.revokeUrl });
  clearCharacterRuntimeThumbnails();
});
afterEach(() => { cleanup(); clearCharacterRuntimeThumbnails(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("runtime character thumbnail lifecycle", () => {
  it("publishes the completed capture after StrictMode setup cleanup setup", async () => {
    render(<StrictMode>{fixture(host())}</StrictMode>);
    await settleCapture();
    expect(screen.getByRole("status").textContent).toBe("blob:thumbnail");
    expect(capture.encode).toHaveBeenCalledTimes(1);
    expect(capture.release).toHaveBeenCalledTimes(1);
  });

  it("미리보기 픽셀을 기다리는 중에도 편집할 수 있고 그 사이에 바뀐 모델의 결과는 버린다", async () => {
    const pending = Promise.withResolvers<Uint8ClampedArray>();
    capture.read.mockReturnValueOnce(pending.promise);
    const h = host();
    const view = render(fixture(h));
    await settleCapture();
    expect(capture.releaseOperation).toHaveBeenCalledExactlyOnceWith("thumbnail");
    expect(capture.release).toHaveBeenCalledOnce();
    expect(capture.encode).not.toHaveBeenCalled();
    view.rerender(fixture({ ...h, activeModelId: "another" }));
    await act(async () => {
      pending.resolve(new Uint8ClampedArray(256 * 320 * 4).fill(255));
      await pending.promise;
    });
    expect(capture.encode).not.toHaveBeenCalled();
    expect(capture.createUrl).not.toHaveBeenCalled();
    expect(capture.save).not.toHaveBeenCalled();
    await settleCapture();
    expect(capture.encode).toHaveBeenCalledOnce();
  });

  it("restores helpers and releases capture authority before asynchronous PNG encoding", async () => {
    const pending = Promise.withResolvers<Blob>();
    capture.encode.mockReturnValue(pending.promise);
    render(fixture(host()));
    await settleCapture();
    expect(capture.acquire).toHaveBeenCalledExactlyOnceWith("thumbnail", "portrait");
    expect(capture.lease).toHaveBeenCalledWith({ subjectOnly: true });
    expect(capture.release).toHaveBeenCalledOnce();
    expect(capture.releaseOperation).toHaveBeenCalledWith("thumbnail");
    expect(capture.read.mock.invocationCallOrder[0]).toBeLessThan(capture.release.mock.invocationCallOrder[0]!);
    expect(capture.release.mock.invocationCallOrder[0]).toBeLessThan(capture.releaseOperation.mock.invocationCallOrder[0]!);
    expect(capture.releaseOperation.mock.invocationCallOrder[0]).toBeLessThan(capture.encode.mock.invocationCallOrder[0]!);
    expect(screen.getByRole("status").textContent).toBe("empty");
    await act(async () => { pending.resolve(new Blob(["ready"])); await pending.promise; });
    expect(screen.getByRole("status").textContent).toBe("blob:thumbnail");
  });

  it("never hides the export environment when a cooperative PNG already owns capture authority", async () => {
    capture.acquire.mockReturnValue(false);
    const h = host();
    const view = render(fixture(h));
    await settleCapture();
    expect(capture.lease).not.toHaveBeenCalled();
    expect(capture.read).not.toHaveBeenCalled();
    expect(capture.encode).not.toHaveBeenCalled();
    expect(capture.releaseOperation).not.toHaveBeenCalled();
    // Export state changes cause a new idle capture attempt, after its owner releases.
    view.rerender(fixture({ ...h, isCapturing: true }));
    capture.acquire.mockReturnValue(true);
    view.rerender(fixture(h));
    await settleCapture();
    expect(capture.read).toHaveBeenCalledOnce();
  });

  it.each(["readback", "helper acquisition", "helper restoration"])("releases shared authority if %s fails", async (failure) => {
    if (failure === "readback") capture.read.mockImplementation(() => { throw new Error("readback"); });
    if (failure === "helper acquisition") capture.lease.mockImplementation(() => { throw new Error("lease"); });
    if (failure === "helper restoration") capture.release.mockImplementation(() => { throw new Error("restore"); });
    render(fixture(host()));
    await settleCapture();
    expect(capture.releaseOperation).toHaveBeenCalledExactlyOnceWith("thumbnail");
    expect(capture.encode).not.toHaveBeenCalled();
    expect(capture.createUrl).not.toHaveBeenCalled();
    if (failure !== "helper acquisition") expect(capture.release).toHaveBeenCalledOnce();
  });

  it.each([
    { previewEntryId: "hair:audition" }, { compareActive: true }, { busyReason: "출력 중" },
  ])("hides the committed image and skips capture while a transient state is active: %j", async (transient) => {
    const h = host();
    const view = render(fixture(h));
    await settleCapture();
    view.rerender(fixture(h, { ...binding, ...transient }));
    expect(screen.getByRole("status").textContent).toBe("empty");
    await settleCapture();
    expect(capture.read).toHaveBeenCalledOnce();
    view.rerender(fixture(h));
    expect(screen.getByRole("status").textContent).toBe("blob:thumbnail");
  });

  it("invalidates a detailed appearance change even when the same preset remains selected", async () => {
    const h = host();
    const view = render(fixture(h));
    await settleCapture();
    capture.createUrl.mockReturnValue("blob:new-length");
    view.rerender(fixture({ ...h, avatarForgeState: { hair: { length: 0.8 } } }));
    expect(screen.getByRole("status").textContent).toBe("empty");
    await settleCapture();
    expect(screen.getByRole("status").textContent).toBe("blob:new-length");
    expect(capture.revokeUrl).toHaveBeenCalledWith("blob:thumbnail");
  });

  it("실행 취소와 다시 실행은 같은 배역의 PNG를 다시 쓰고 문서 미리보기도 갱신한다", async () => {
    const normal = host();
    const role = { ...normal, avatarForgeState: { hair: { length: 0.84 } } };
    const show = (ports: ReturnType<typeof host>, documentId = "lead") => (
      <><CharacterRuntimeThumbnailRecorder h={poserTestHost(ports)} binding={binding} documentId={documentId} /><Preview /></>
    );
    const a = new Blob(["처음"]), b = new Blob(["배역"]);
    capture.encode.mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    capture.createUrl.mockImplementation((blob: Blob) => blob === a ? "blob:first" : "blob:role");
    const view = render(show(normal));
    await settleCapture();
    view.rerender(show(role));
    await settleCapture();
    for (const [ports, expected] of [[normal, "blob:first"], [role, "blob:role"]] as const) {
      view.rerender(show(ports));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(screen.getByRole("status").textContent).toBe(expected);
    }
    expect(capture.read).toHaveBeenCalledTimes(2);
    expect(capture.encode).toHaveBeenCalledTimes(2);
    expect(capture.lease).toHaveBeenCalledTimes(2);
    expect(capture.save.mock.calls.map(([, blob]) => blob)).toEqual([a, b, a, b]);
    expect(capture.save.mock.calls[2]?.[2]?.()).toBe(false);
    expect(capture.save.mock.calls[3]?.[2]?.()).toBe(true);
    view.rerender(show(role, "extra"));
    expect(screen.getByRole("status").textContent).toBe("empty");
    await settleCapture();
    expect(capture.read).toHaveBeenCalledTimes(3);
    expect(capture.save).toHaveBeenLastCalledWith("extra", expect.any(Blob), expect.any(Function));
  });

  it("같은 배역에서 펜선·헤어·툰 음영을 바꾸면 새로 찍고 그대로 되돌린 외형만 재사용한다", async () => {
    const h = poserTestHost(host());
    const original = fixtureDocument();
    const ink = { ...original, surfaceInk: { ...original.surfaceInk, layers: original.surfaceInk.layers.map(layer =>
      ({ ...layer, strokes: layer.strokes.slice(1) })) } };
    const hair: typeof original = { ...ink, groom: { ...ink.groom, groups: [{
      groupId: "fringe", name: "앞머리", scalpRegionId: "front", materialId: "hair", visible: true, locked: false,
      profile: { baseWidth: 0.12, taper: 0.8, lengthScale: 1, curl: 0.2, wave: 0.1, clump: 0.3, noise: 0,
        rootRotation: 0, lineOnly: false, fill: true, segmentsPerSpan: 4 },
      guides: [{ guideId: "bang", status: "valid", points: [
        { position: [0, 1.7, 0], width: 1, twist: 0 }, { position: [0, 1.6, 0.1], width: 0.8, twist: 0 },
      ] }],
    }] } };
    const show = (doc: typeof original, material = DEFAULT_TOON_MATERIAL_SETTINGS) => (
      <CharacterShaperSessionSettingsProvider initialMaterial={material}>
        <CharacterRuntimeThumbnailRecorder h={h} binding={binding} documentId="lead" readDrawing={() => doc} />
        <Preview />
      </CharacterShaperSessionSettingsProvider>
    );
    const first = new Blob(["펜선 두 획"]);
    capture.encode.mockResolvedValueOnce(first);
    const view = render(show(original));
    await settleCapture();
    for (const next of [show(ink), show(hair), show(hair, { ...DEFAULT_TOON_MATERIAL_SETTINGS, shadePos: 0.3 })]) {
      view.rerender(next);
      expect(screen.getByRole("status").textContent).toBe("empty");
      await settleCapture();
    }
    view.rerender(show(original));
    await settleCapture();
    expect(capture.read).toHaveBeenCalledTimes(4);
    expect(capture.save).toHaveBeenCalledTimes(5);
    expect(capture.save).toHaveBeenLastCalledWith("lead", first, expect.any(Function));
  });

  it("그리는 동안은 촬영을 보류하고 PNG 인코딩 도중 먼저 바뀐 펜선도 감지한다", async () => {
    const h = poserTestHost(host());
    const original = fixtureDocument();
    let drawing: typeof original | null = null;
    const pending = Promise.withResolvers<Blob>();
    capture.encode.mockReturnValueOnce(pending.promise);
    const show = () => <CharacterRuntimeThumbnailRecorder h={h} binding={binding} documentId="lead" readDrawing={() => drawing} />;
    const view = render(show());
    await settleCapture();
    expect(capture.read).not.toHaveBeenCalled();
    drawing = original;
    view.rerender(show());
    await settleCapture();
    expect(capture.encode).toHaveBeenCalledTimes(1);
    drawing = { ...original, surfaceInk: { ...original.surfaceInk, layers: [] } };
    await act(async () => { pending.resolve(new Blob(["옛 그림"])); });
    expect(capture.createUrl).not.toHaveBeenCalled();
    expect(capture.save).not.toHaveBeenCalled();
    view.rerender(show());
    await settleCapture();
    expect(capture.save).toHaveBeenCalledTimes(1);
  });

  it("최근 여덟 외형만 남기고 기록을 비우거나 촬영 대상이 사라지면 재사용하지 않는다", async () => {
    const h = host();
    const pose = (index: number) => fixture({ ...h, avatarForgeState: { hair: { length: index / 10 } } });
    const view = render(pose(0));
    await settleCapture();
    for (let index = 1; index < 9; index++) {
      view.rerender(pose(index));
      await settleCapture();
    }
    expect(capture.read).toHaveBeenCalledTimes(9);
    view.rerender(pose(1));
    await settleCapture();
    expect(capture.read).toHaveBeenCalledTimes(9);
    view.rerender(pose(0));
    await settleCapture();
    expect(capture.read).toHaveBeenCalledTimes(10);
    h.vrm.scene.removeFromParent();
    view.rerender(pose(1));
    await settleCapture();
    expect(screen.getByRole("status").textContent).toBe("empty");
    expect(capture.createUrl).toHaveBeenCalledTimes(11);
    h.captureRef.current.scene.add(h.vrm.scene);
    act(() => clearCharacterRuntimeThumbnails());
    view.rerender(pose(8));
    await settleCapture();
    expect(capture.read).toHaveBeenCalledTimes(11);
  });

  it("includes full pose and accessory state outside the recipe in appearance identity", async () => {
    const captureFullState = vi.fn().mockReturnValue({ fingerEdits: { leftIndex: 0.2 } });
    const h = host({ captureFullState });
    const view = render(fixture(h));
    await settleCapture();
    captureFullState.mockReturnValue({ fingerEdits: { leftIndex: 0.9 } });
    view.rerender(fixture({ ...h }));
    expect(screen.getByRole("status").textContent).toBe("empty");
    await settleCapture();
    expect(capture.read).toHaveBeenCalledTimes(2);
  });

  it("렌더에서 만든 스냅숏을 공유하되 캡처 직전에는 같은 객체에서 바뀐 옷의 품도 확인한다", async () => {
    const wardrobe = { top: { itemId: "shirt", fit: 1 } };
    const captureFullState = vi.fn(() => ({ wardrobe: structuredClone(wardrobe) }));
    const h = { ...host({ captureFullState }), captureRenderState: captureFullState() };
    const view = render(fixture(h));
    for (let index = 0; index < 10; index++) view.rerender(fixture({ ...h }));
    expect(captureFullState).toHaveBeenCalledTimes(1);
    wardrobe.top.fit = 1.2;
    await settleCapture();
    expect(captureFullState).toHaveBeenCalledTimes(2);
    expect(capture.read).not.toHaveBeenCalled();
    h.captureRenderState = captureFullState();
    view.rerender(fixture({ ...h }));
    await settleCapture();
    expect(capture.read).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toBe("blob:thumbnail");
  });

  it("rejects an encode superseded by a new appearance before creating an object URL", async () => {
    const pending = Promise.withResolvers<Blob>();
    capture.encode.mockReturnValueOnce(pending.promise);
    const h = host();
    const view = render(fixture(h));
    await settleCapture();
    const signal = capture.encode.mock.calls[0]![2].signal as AbortSignal;
    view.rerender(fixture({ ...h, avatarForgeState: { hair: { length: 0.8 } } }));
    expect(signal.aborted).toBe(true);
    await act(async () => { pending.resolve(new Blob(["obsolete"])); await pending.promise; });
    expect(capture.createUrl).not.toHaveBeenCalled();
    await settleCapture();
    expect(capture.createUrl).toHaveBeenCalledOnce();
  });

  it("does not reuse a previous model instance's image after reloading the same model ID", async () => {
    const h = host();
    const view = render(fixture(h));
    await settleCapture();
    view.rerender(fixture({ ...h, vrm: { ...h.vrm } }));
    expect(screen.getByRole("status").textContent).toBe("empty");
    await settleCapture();
    expect(capture.read).toHaveBeenCalledTimes(2);
  });

  it.each(["camera", "detached", "vrm"])("인코딩 중 촬영 대상이 바뀌면 사진을 공개하지 않는다 (%s)", async (change) => {
    const pending = Promise.withResolvers<Blob>();
    capture.encode.mockReturnValueOnce(pending.promise);
    const h = host();
    render(fixture(h));
    await settleCapture();
    if (change === "camera") h.captureRef.current.camera = new PerspectiveCamera();
    if (change === "detached") h.vrm.scene.removeFromParent();
    if (change === "vrm") h.vrm = { ...h.vrm };
    await act(async () => { pending.resolve(new Blob(["old-camera"])); await pending.promise; });
    expect(capture.createUrl).not.toHaveBeenCalled();
  });

  it.each([16 / 9, 9 / 16])("편집 카메라 비율 %s와 후면 확대를 유지하고 카드와 내 캐릭터에 정면 전신 한 장을 쓴다", async (aspect) => {
    const h = host();
    const { camera, scene } = h.captureRef.current;
    camera.position.set(0.4, 0.5, -0.2);
    camera.lookAt(0.4, 0.5, 0);
    camera.zoom = 4;
    camera.setViewOffset(900 * aspect, 900, 20, 50, 100, 150);
    camera.updateMatrixWorld();
    const before = camera.toJSON();
    const view = render(<CharacterRuntimeThumbnailRecorder h={poserTestHost(h)} binding={binding} documentId="portrait" />);
    await settleCapture();
    const portrait: PerspectiveCamera = capture.read.mock.calls[0]![2];
    expect(portrait).not.toBe(camera);
    expect(portrait.position.z).toBeGreaterThan(0);
    expect(portrait.aspect).toBe(256 / 320);
    expect(portrait.view).toBeNull();
    expect(portrait.zoom).toBe(1);
    for (const y of [0, 1.8]) {
      const point = new Vector3(0, y, 0.18).project(portrait);
      expect(Math.abs(point.y)).toBeGreaterThan(0.8);
      expect(Math.abs(point.y)).toBeLessThan(0.9);
      expect(Math.abs(point.z)).toBeLessThan(1);
    }
    expect(camera.toJSON()).toEqual(before);
    expect(capture.read).toHaveBeenCalledWith(expect.anything(), scene, portrait, { width: 256, height: 320 }, { alpha: 0 });
    expect(capture.encode).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), { width: 256, height: 320 }, { signal: expect.any(AbortSignal) });
    expect(capture.save).toHaveBeenCalledWith("portrait", expect.any(Blob), expect.any(Function));
    camera.position.z = 5;
    view.rerender(<CharacterRuntimeThumbnailRecorder h={poserTestHost({ ...h })} binding={binding} documentId="portrait" />);
    await settleCapture();
    expect(capture.read).toHaveBeenCalledOnce();
  });

  it("돌아선 VRM 0.x의 실제 정면에서 촬영한다", async () => {
    const h = host();
    h.vrm.meta.metaVersion = "0";
    h.vrm.scene.rotation.y = Math.PI / 2;
    h.vrm.scene.userData.studioVrmBaseRotationY = Math.PI;
    render(fixture(h));
    await settleCapture();
    const camera: PerspectiveCamera = capture.read.mock.calls[0]![2];
    expect(camera.position.x).toBeLessThan(-1);
    expect(camera.position.z).toBeCloseTo(0);
  });

  it("손끝의 스킨 변형을 담고 숨긴 면과 그리기 범위 밖의 정점은 한 번도 읽지 않는다", async () => {
    const h = host();
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([0, 1.6, 0, 0.05, 1.6, 0, 0, 1.7, 0, 200, 0, 0, -200, 0, 0], 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(20), 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(Array(5).fill([1, 0, 0, 0]).flat(), 4));
    geometry.setIndex([0, 1, 3, 0, 1, 2, 0, 1, 4]);
    geometry.setDrawRange(3, 6);
    geometry.addGroup(0, 6, 0);
    geometry.addGroup(6, 3, 1);
    const hand = new SkinnedMesh(geometry, [new MeshBasicMaterial(), new MeshBasicMaterial({ visible: false })]);
    const bone = new Bone();
    hand.add(bone);
    hand.bind(new Skeleton([bone]));
    bone.position.set(1.15, 0.7, 0.1);
    const read = vi.spyOn(hand, "getVertexPosition");
    const hidden = new Mesh(new BoxGeometry(300, 300, 300));
    hidden.layers.set(2);
    h.vrm.scene.add(hand, hidden);
    render(fixture(h));
    await settleCapture();
    const camera: PerspectiveCamera = capture.read.mock.calls[0]![2];
    const tip = new Vector3(1.15, 2.4, 0.1).project(camera);
    expect(Math.abs(tip.x)).toBeLessThan(0.9);
    expect(tip.y).toBeGreaterThan(0.7);
    expect(tip.y).toBeLessThan(0.9);
    expect(read.mock.calls.map(([index]) => index)).toEqual([0, 1, 2]);
  });

  it.each(["detached", "hidden", "transparent"])("유효한 전신 이미지가 없으면 기존 대체 그림을 유지한다 (%s)", async (failure) => {
    const h = host();
    if (failure === "detached") h.vrm.scene.removeFromParent();
    if (failure === "hidden") h.vrm.scene.children[0].visible = false;
    if (failure === "transparent") capture.read.mockReturnValue(new Uint8ClampedArray(256 * 320 * 4));
    render(fixture(h));
    await settleCapture();
    expect(capture.read).toHaveBeenCalledTimes(failure === "transparent" ? 1 : 0);
    const attempts = failure === "detached" ? 0 : 1;
    expect(capture.release).toHaveBeenCalledTimes(attempts);
    expect(capture.releaseOperation).toHaveBeenCalledTimes(attempts);
    expect(capture.encode).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("empty");
  });

  it("does not publish an encode that completes after a real unmount", async () => {
    const pending = Promise.withResolvers<Blob>();
    capture.encode.mockReturnValue(pending.promise);
    const view = render(<StrictMode>{fixture(host())}</StrictMode>);
    await settleCapture();
    view.unmount();
    expect(capture.encode.mock.calls[0]![2].signal.aborted).toBe(true);
    await act(async () => { pending.resolve(new Blob(["late"])); await pending.promise; });
    expect(capture.createUrl).not.toHaveBeenCalled();
    expect(capture.release).toHaveBeenCalledTimes(1);
  });
});
