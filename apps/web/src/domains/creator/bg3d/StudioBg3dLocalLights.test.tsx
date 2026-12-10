// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { PointLight, Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dLocalLight, type StudioBg3dLocalLight } from "../contracts/studio-bg3d-local-lights";
import { StudioBg3dCaptureEnvironmentAuthority } from "./StudioBg3dCaptureEnvironmentAuthority";
import { StudioBg3dLocalLights } from "./StudioBg3dLocalLights";
import { createStudioBg3dCaptureEnvironmentIntent } from "./studio-bg3d-capture-environment-intent";
import { useStudioBg3dCaptureEnvironmentReporter } from "./studio-bg3d-capture-environment-context";
import { acquireStudioBg3dCaptureEnvironmentReceipt } from "./studio-bg3d-capture-environment-receipt";

interface State { readonly scene: Scene; readonly gl: { readonly isWebGLRenderer: boolean; readonly domElement: HTMLCanvasElement }; readonly invalidate: () => void }
const io = vi.hoisted(() => ({ read: vi.fn<() => State>() }));
vi.mock("@react-three/fiber", () => ({ useThree: <T,>(selector: (state: State) => T) => selector(io.read()) }));
function EnvironmentFixture() {
  const reporter = useStudioBg3dCaptureEnvironmentReporter();
  useEffect(() => reporter?.report("panorama", { ready: Promise.resolve(true), isApplied: () => true }), [reporter]); return null;
}
function Presentation({ lights, onError = () => {} }: { readonly lights: readonly StudioBg3dLocalLight[]; readonly onError?: (message: string) => void }) {
  const intent = createStudioBg3dCaptureEnvironmentIntent({ settings: { source: "procedural", assetId: null, intensity: 1, rotationDegrees: 0, useAsBackground: false }, fileTier: "2k", skyPresetId: "clear_day", panoramaRotationDegrees: 0, immersiveAr: false, localLights: lights });
  return <StudioBg3dCaptureEnvironmentAuthority intent={intent}><EnvironmentFixture />
    <StudioBg3dLocalLights lights={lights} shadows={false} shadowMapSize={0} onError={onError} />
  </StudioBg3dCaptureEnvironmentAuthority>;
}
function fixture(webgl = true) {
  const state: State = { scene: new Scene(), gl: { isWebGLRenderer: webgl, domElement: document.createElement("canvas") }, invalidate: vi.fn() };
  io.read.mockReturnValue(state); return { ...state, acquire: () => acquireStudioBg3dCaptureEnvironmentReceipt(state.scene, state.gl, { timeoutMs: 250 }) };
}
afterEach(cleanup);

describe("지역 조명 생산자·캡처 영수증", () => {
  it("실제 조명 적용 뒤만 ready이고 새 컷에서 빈 조명을 적용하면 이전 영수증을 폐기한다", async () => {
    const f = fixture(), lights = [createStudioBg3dLocalLight("point", "a", "실내")];
    const view = render(<Presentation lights={lights} />); const before = await f.acquire(); before.assertCurrent();
    expect(f.scene.getObjectByName("a")).toBeInstanceOf(PointLight);
    view.rerender(<Presentation lights={[]} />); expect(() => before.assertCurrent()).toThrow();
    const after = await f.acquire(); after.assertCurrent(); expect(f.scene.getObjectByName("a")).toBeUndefined();
    expect(after.fingerprint).not.toBe(before.fingerprint); view.unmount(); expect(() => after.assertCurrent()).toThrow();
  });
  it("같은 값으로 재렌더하면 binding을 유지하고 실제 조명 변조는 캡처를 거부한다", async () => {
    const f = fixture(), lights = [createStudioBg3dLocalLight("point", "a", "실내")];
    const view = render(<Presentation lights={lights} />), receipt = await f.acquire();
    const object = f.scene.getObjectByName("a"); if (!(object instanceof PointLight)) throw Error("실제 조명 누락");
    view.rerender(<Presentation lights={lights.map((light) => ({ ...light }))} />);
    receipt.assertCurrent(); expect(f.scene.getObjectByName("a")).toBe(object);
    object.intensity = 1; expect(() => receipt.assertCurrent()).toThrow();
  });
  it("미지원 렌더러의 활성 조명을 무시하지 않고 실패하며 빈 조명은 허용한다", async () => {
    const f = fixture(false), onError = vi.fn();
    const view = render(<Presentation lights={[createStudioBg3dLocalLight("rect", "a", "창문")]} onError={onError} />);
    await expect(f.acquire()).rejects.toMatchObject({ code: "failed" }); expect(onError).toHaveBeenCalledWith(expect.stringContaining("WebGL"));
    await act(async () => view.rerender(<Presentation lights={[]} onError={onError} />));
    (await f.acquire()).assertCurrent();
  });
});
