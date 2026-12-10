// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { PerspectiveCamera, Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_STUDIO_BG3D_RENDER_EFFECTS as DEFAULT, type StudioBg3dRenderEffects as Settings } from "../contracts/studio-bg3d-render-effects";
import { StudioBg3dCaptureEnvironmentAuthority } from "./StudioBg3dCaptureEnvironmentAuthority";
import { StudioBg3dRenderEffects } from "./StudioBg3dRenderEffects";
import { createStudioBg3dCaptureEnvironmentIntent } from "./studio-bg3d-capture-environment-intent";
import { useStudioBg3dCaptureEnvironmentReporter } from "./studio-bg3d-capture-environment-context";
import { acquireStudioBg3dCaptureEnvironmentReceipt } from "./studio-bg3d-capture-environment-receipt";
import { readStudioBg3dRenderEffects } from "./studio-bg3d-render-effects-registry";
import { assertStudioBg3dWebglEffectsSupported } from "./studio-bg3d-webgl-render-effects";
import { mountStudioBg3dRenderEffectsViewport } from "./studio-bg3d-render-effects-viewport";

interface State { readonly scene: Scene; readonly camera: PerspectiveCamera; readonly gl: { readonly domElement: HTMLCanvasElement }; readonly invalidate: () => void }
const io = vi.hoisted(() => ({ read: vi.fn<() => State>(), valid: true, dispose: vi.fn() }));
vi.mock("@react-three/fiber", () => ({ useThree: <T,>(selector: (state: State) => T) => selector(io.read()) }));
vi.mock("./studio-bg3d-webgl-render-effects", () => ({ assertStudioBg3dWebglEffectsSupported: vi.fn() }));
vi.mock("./studio-bg3d-render-effects-viewport", () => ({ mountStudioBg3dRenderEffectsViewport: vi.fn(() => ({ isApplied: () => io.valid, dispose: io.dispose })) }));
function Environment() { const reporter = useStudioBg3dCaptureEnvironmentReporter(); useEffect(() => reporter?.report("panorama", { ready: Promise.resolve(true), isApplied: () => true }), [reporter]); return null; }
function Presentation({ settings, onError }: { readonly settings: Settings | null; readonly onError: (message: string) => void }) {
  const intent = createStudioBg3dCaptureEnvironmentIntent({ settings: { source: "procedural", assetId: null, intensity: 1, rotationDegrees: 0, useAsBackground: false }, fileTier: "2k", skyPresetId: "clear_day", panoramaRotationDegrees: 0, immersiveAr: false, renderEffects: settings });
  return <StudioBg3dCaptureEnvironmentAuthority intent={intent}><Environment /><StudioBg3dRenderEffects settings={settings} onError={onError} /></StudioBg3dCaptureEnvironmentAuthority>;
}
function fixture() {
  io.valid = true; const state: State = { scene: new Scene(), camera: new PerspectiveCamera(), gl: { domElement: document.createElement("canvas") }, invalidate: vi.fn() };
  io.read.mockReturnValue(state); return { ...state, acquire: () => acquireStudioBg3dCaptureEnvironmentReceipt(state.scene, state.gl, { timeoutMs: 250 }) };
}
afterEach(() => { cleanup(); vi.mocked(assertStudioBg3dWebglEffectsSupported).mockReset(); vi.mocked(mountStudioBg3dRenderEffectsViewport).mockClear(); io.dispose.mockClear(); });
describe("화면 효과 생산자·환경 영수증", () => {
  it("같은 정본은 재설치하지 않고 draw 실패·컷 변경·해제를 영수증에 반영한다", async () => {
    const f = fixture(), settings = { ...DEFAULT, bloom: { ...DEFAULT.bloom, enabled: true } }, onError = vi.fn();
    const view = render(<Presentation settings={settings} onError={onError} />), before = await f.acquire(); before.assertCurrent();
    expect(readStudioBg3dRenderEffects(f.scene)).toEqual(settings); expect(mountStudioBg3dRenderEffectsViewport).toHaveBeenCalledOnce();
    view.rerender(<Presentation settings={{ ...settings }} onError={onError} />); before.assertCurrent(); expect(mountStudioBg3dRenderEffectsViewport).toHaveBeenCalledOnce();
    io.valid = false; expect(() => before.assertCurrent()).toThrow(); io.valid = true;
    view.rerender(<Presentation settings={null} onError={onError} />); expect(() => before.assertCurrent()).toThrow();
    const after = await f.acquire(); after.assertCurrent(); expect(after.fingerprint).not.toBe(before.fingerprint);
    expect(readStudioBg3dRenderEffects(f.scene)).toBeNull(); expect(io.dispose).toHaveBeenCalledOnce();
    view.unmount(); expect(() => after.assertCurrent()).toThrow(); expect(readStudioBg3dRenderEffects(f.scene)).toBeNull();
  });
  it("미지원 renderer의 활성 효과는 준비 실패를 게시하며 효과를 끄면 회복한다", async () => {
    const f = fixture(), onError = vi.fn(); vi.mocked(assertStudioBg3dWebglEffectsSupported).mockImplementation(() => { throw Error("WebGL2 HDR 필요"); });
    const view = render(<Presentation settings={{ ...DEFAULT, bloom: { ...DEFAULT.bloom, enabled: true } }} onError={onError} />);
    await expect(f.acquire()).rejects.toMatchObject({ code: "failed" }); expect(onError).toHaveBeenCalledWith("WebGL2 HDR 필요"); expect(mountStudioBg3dRenderEffectsViewport).not.toHaveBeenCalled();
    view.rerender(<Presentation settings={null} onError={onError} />); (await f.acquire()).assertCurrent();
  });
});
