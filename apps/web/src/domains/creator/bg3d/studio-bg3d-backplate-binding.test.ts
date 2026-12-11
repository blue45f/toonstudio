import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasTexture, Color, LinearFilter, PerspectiveCamera, Scene, Texture, Vector3, Vector4 } from "three";
import { createStudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";
import { mountStudioBg3dBackplate } from "./studio-bg3d-backplate-binding";
import { createStudioBg3dEmissiveMaterials } from "./studio-bg3d-emissive-materials";
import { studioBg3dBackplateUv } from "./studio-bg3d-backplate-transform";

const SETTINGS = createStudioBg3dBackplateSettings({ hash: `sha256:${"1".repeat(64)}`, byteSize: 24, mime: "image/png", width: 4, height: 2 });
function fixture() {
  const closes: (() => void)[] = [], canvases: { width: number; height: number }[] = [];
  const fills: { style: string; alpha: number; mode: string }[] = [];
  const context = { fillStyle: "", globalAlpha: 1, globalCompositeOperation: "source-over", clearRect() {}, drawImage() {},
    fillRect() { fills.push({ style: this.fillStyle, alpha: this.globalAlpha, mode: this.globalCompositeOperation }); } };
  vi.stubGlobal("document", { createElement: () => { const canvas = { width: 0, height: 0, getContext: () => context }; canvases.push(canvas); return canvas; } });
  vi.stubGlobal("createImageBitmap", async () => { const close = vi.fn(); closes.push(close); return { width: 4, height: 2, close }; });
  const scene = new Scene(), renderer = { capabilities: { maxTextureSize: 4096 }, getCurrentViewport: (out: Vector4) => out.set(0, 0, 800, 600) };
  const read = vi.fn(async () => new Uint8Array(24)), error = vi.fn();
  const camera = new PerspectiveCamera(50, 4 / 3);
  const draw = () => Reflect.apply(scene.onBeforeRender, scene, [renderer, scene, camera]);
  return { scene, renderer, camera, draw, read, error, closes, canvases, fills };
}
afterEach(() => vi.unstubAllGlobals());

describe("실제 Three 배경 슬롯의 이미지 수명·카메라 연결", () => {
  it("장면 노드 없이 배경 슬롯만 소유하고 원래 환경을 유지하며 해제한다", async () => {
    const f = fixture(), old = new Color("#334455"), environment = new Texture();
    f.scene.background = old; f.scene.environment = environment;
    const previous = f.scene.onBeforeRender;
    const binding = mountStudioBg3dBackplate(f.scene, f.renderer, SETTINGS, "#ffffff", f.error, f.read);
    expect(await binding.ready).toBe(true); expect(binding.isApplied()).toBe(true);
    expect(f.scene.background).toBeInstanceOf(CanvasTexture); expect(f.scene.children).toHaveLength(0); expect(f.scene.environment).toBe(environment);
    const texture = binding.texture; if (!texture) throw Error("texture 없음"); const dispose = vi.spyOn(texture, "dispose");
    expect(texture.minFilter).toBe(LinearFilter); expect(texture.generateMipmaps).toBe(false);
    binding.dispose(); binding.dispose(); expect(dispose).toHaveBeenCalledOnce(); expect(f.scene.background).toBe(old);
    expect(f.scene.onBeforeRender).toBe(previous); expect(f.canvases[0]).toMatchObject({ width: 0, height: 0 }); expect(f.closes[0]).toHaveBeenCalledOnce();
  });
  it("발광 마스크는 Studio 배경 이미지와 함께 쓰되 외부 렌더 훅이 섞이면 거절한다", async () => {
    const f = fixture(), materials = createStudioBg3dEmissiveMaterials();
    const binding = mountStudioBg3dBackplate(f.scene, f.renderer, SETTINGS, "#ffffff", f.error, f.read);
    expect(await binding.ready).toBe(true);
    const texture = binding.texture, matrix = texture?.matrix.clone();
    const restore = materials.begin(f.scene, f.camera);
    f.scene.background = null; f.draw();
    expect(texture?.matrix).toEqual(matrix);
    restore(); f.scene.background = texture; binding.dispose();
    f.scene.onBeforeRender = vi.fn();
    const nested = mountStudioBg3dBackplate(f.scene, f.renderer, SETTINGS, "#ffffff", f.error, f.read);
    expect(await nested.ready).toBe(true);
    expect(() => materials.begin(f.scene, f.camera)).toThrow(/사용자 정의/u);
    nested.dispose(); materials.dispose();
  });
  it("카메라 viewOffset을 캡처 직전 읽어 중앙 crop·타일 행렬을 갱신한다", async () => {
    const f = fixture(); const settings = { ...SETTINGS, rotationDegrees: 27, flipX: true, offsetY: 0.2 };
    const binding = mountStudioBg3dBackplate(f.scene, f.renderer, settings, "#ffffff", f.error, f.read);
    await binding.ready; f.draw();
    const texture = binding.texture; if (!texture) throw Error("texture 없음"); const first = texture.matrix.clone();
    f.camera.setViewOffset(1600, 900, 400, 100, 600, 700); f.draw(); expect(texture.matrix.equals(first)).toBe(false);
    const transformed = new Vector3(0.25, 0.75, 1).applyMatrix3(texture.matrix);
    const expected = studioBg3dBackplateUv(settings, { width: 800, height: 600, view: f.camera.view }, 0.25, 0.75);
    expect(transformed.x).toBeCloseTo(expected[0], 12); expect(transformed.y).toBeCloseTo(expected[1], 12);
    f.camera.clearViewOffset(); f.draw(); expect(texture.matrix.equals(first)).toBe(true); binding.dispose();
  });
  it("색 보정 강도 0은 원본 색을 유지하고 1은 alpha를 보존하는 source-atop으로 혼합한다", async () => {
    const f = fixture(); const plain = mountStudioBg3dBackplate(f.scene, f.renderer, SETTINGS, "#aabbcc", f.error, f.read);
    await plain.ready; expect(f.fills).toEqual([{ style: "#aabbcc", alpha: 1, mode: "destination-over" }]); plain.dispose(); f.fills.length = 0;
    const tinted = mountStudioBg3dBackplate(f.scene, f.renderer, { ...SETTINGS, tint: "#112233", tintStrength: 1 }, "#aabbcc", f.error, f.read);
    await tinted.ready; expect(f.fills[0]).toEqual({ style: "#112233", alpha: 1, mode: "source-atop" }); tinted.dispose();
  });
  it("해제 후 늦게 읽힌 이미지가 새 배경을 덮지 않으며 외부 소유자의 값을 복원으로 덮지 않는다", async () => {
    const f = fixture(); let resolve: (bytes: Uint8Array<ArrayBuffer>) => void = () => {};
    const read = () => new Promise<Uint8Array<ArrayBuffer>>((done) => { resolve = done; });
    const pending = mountStudioBg3dBackplate(f.scene, f.renderer, SETTINGS, "#ffffff", f.error, read);
    pending.dispose(); const external = new Color("#123456"); f.scene.background = external;
    resolve(new Uint8Array(24)); expect(await pending.ready).toBe(false); expect(f.scene.background).toBe(external); expect(f.error).not.toHaveBeenCalled();
    const active = mountStudioBg3dBackplate(f.scene, f.renderer, SETTINGS, "#ffffff", f.error, f.read); await active.ready;
    f.scene.background = external; expect(active.isApplied()).toBe(false); active.dispose(); expect(f.scene.background).toBe(external);
  });
  it("GPU 텍스처 제한과 바이트 읽기 실패를 준비 완료로 보고하지 않는다", async () => {
    const f = fixture(); const huge = mountStudioBg3dBackplate(f.scene, { capabilities: { maxTextureSize: 4 } }, SETTINGS, "#ffffff", f.error, f.read);
    expect(await huge.ready).toBe(false); expect(f.read).not.toHaveBeenCalled(); expect(f.error).toHaveBeenCalledWith(expect.stringContaining("GPU")); huge.dispose();
    const failed = mountStudioBg3dBackplate(f.scene, f.renderer, SETTINGS, "#ffffff", f.error, async () => { throw Error("CAS 손상"); });
    expect(await failed.ready).toBe(false); expect(f.error).toHaveBeenLastCalledWith("CAS 손상"); failed.dispose();
  });
});
