// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BgAdaptiveDprController } from "./StudioBg3dSceneNodes";
import { useStudioBg3dRecoveryQuality } from "./useStudioBg3dRecoveryQuality";
import { useStudioBg3dViewportQuality } from "./useStudioBg3dViewportQuality";
import { useStudioBg3dResourceRecoveryHost } from "./studio-bg3d-resource-recovery-host";
import { useStudioBg3dViewportHostObservers, useStudioBg3dViewportHostRef, type StudioBg3dViewportBoxSize } from "./useStudioBg3dViewportHost";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { resolveDeviceQuality } from "./studio-bg3d-editor-derivations";

type FrameSample = { readonly frameloop: "always"; readonly clock: { readonly elapsedTime: number } };
const frame = vi.hoisted<{ sample: ((state: FrameSample, delta: number) => void) | null }>(() => ({ sample: null }));
vi.mock("@react-three/fiber", async importOriginal => ({
  ...await importOriginal<typeof import("@react-three/fiber")>(),
  useFrame: (callback: (state: FrameSample, delta: number) => void) => { frame.sample = callback; },
  useThree: (selector: (state: { gl: object; invalidate(): void }) => unknown) => selector({ gl: {}, invalidate: vi.fn() }),
}));

class MeasuredResizeObserver {
  static readonly live = new Set<MeasuredResizeObserver>();
  constructor(private readonly notify: () => void) { MeasuredResizeObserver.live.add(this); }
  observe() {}
  disconnect() { MeasuredResizeObserver.live.delete(this); }
  fire() { this.notify(); }
}
const measuredBox = { width: 1600, height: 900 };

beforeEach(() => {
  measuredBox.width = 1600; measuredBox.height = 900;
  vi.spyOn(HTMLDivElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, measuredBox.width, measuredBox.height));
  vi.stubGlobal("ResizeObserver", MeasuredResizeObserver);
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("navigator", { deviceMemory: 32, hardwareConcurrency: 16, connection: { saveData: false } });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: fine)", addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); frame.sample = null; MeasuredResizeObserver.live.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function Editor({ sessionKey, canvasKey = 0 }: { readonly sessionKey: string | null; readonly canvasKey?: number }) {
  const recoveryQuality = useStudioBg3dRecoveryQuality(sessionKey);
  const [document, setSceneBaseDocument] = useState(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT);
  const [adaptiveDprScale, setAdaptiveDprScale] = useState(1), [generation, setGeneration] = useState(0);
  const [, setViewportBoxSize] = useState<StudioBg3dViewportBoxSize | null>(null);
  const viewportHostRef = useStudioBg3dViewportHostRef();
  const { deviceSignals, setDeviceSignals, deviceQuality } = useStudioBg3dViewportQuality({ document, isCapturing: false, recoveryCeiling: recoveryQuality.active });
  useStudioBg3dViewportHostObservers({ open: sessionKey !== null, viewportHostRef, setViewportBoxSize, setDeviceSignals });
  const recovery = useStudioBg3dResourceRecoveryHost({ recoveryQuality, setSceneBaseDocument, setWebXrCanvasGeneration: setGeneration });
  return <>
    <button onClick={recovery.reopenLowQuality}>품질 낮춰 다시 열기</button>
    <button onClick={() => setSceneBaseDocument(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT)}>초기 장면 복원</button>
    <output data-testid="quality">{JSON.stringify({ deviceSignals, deviceQuality, lowQualityActive: recovery.lowQualityActive,
      restoredQuality: resolveDeviceQuality(document, viewportHostRef.current, "edit", recoveryQuality.active),
      documentAntialias: document.render.antialias,
      adaptiveDprScale, canvasDpr: Math.min(1.5, deviceQuality.effectiveDpr * adaptiveDprScale) })}</output>
    {sessionKey !== null ? <div key={`${canvasKey}:${generation}`} ref={viewportHostRef}>
      <BgAdaptiveDprController targetFps={deviceQuality.targetFps} paused={false} resolutionPolicy="adaptive" onScaleChange={setAdaptiveDprScale} />
    </div> : null}
  </>;
}
function quality() {
  const value: unknown = JSON.parse(screen.getByTestId("quality").textContent ?? "null");
  return value;
}
function samples(count: number, delta: number) {
  act(() => { for (let i = 0; i < count; i++) frame.sample?.({ frameloop: "always", clock: { elapsedTime: i * delta } }, delta); });
}

describe("실제 복구 호스트·뷰포트 관측·DPR governor 연결", () => {
  it("관측 신호는 원본을 유지하고 resize와 Canvas 재마운트·성능 회복이 저품질 상한을 풀지 않는다", () => {
    const view = render(<Editor sessionKey="scene" />);
    expect(quality()).toMatchObject({ lowQualityActive: false, adaptiveDprScale: 1, canvasDpr: 1.5,
      deviceSignals: { cssWidth: 1600, cssHeight: 900, devicePixelRatio: 2, pointer: "fine", saveData: false, deviceMemoryGb: 32, hardwareConcurrency: 16 },
      restoredQuality: { profile: "desktop", effectiveDpr: 2 },
      deviceQuality: { profile: "desktop", effectiveDpr: 2, antialias: true } });
    fireEvent.click(screen.getByRole("button", { name: "품질 낮춰 다시 열기" }));
    expect(quality()).toMatchObject({ lowQualityActive: true, adaptiveDprScale: 1, canvasDpr: 0.75,
      deviceSignals: { devicePixelRatio: 2, pointer: "fine", saveData: false, deviceMemoryGb: 32, hardwareConcurrency: 16 },
      restoredQuality: { profile: "mobile", effectiveDpr: 0.75 },
      documentAntialias: false, deviceQuality: { profile: "mobile", effectiveDpr: 0.75, cssWidth: 1600, cssHeight: 900, antialias: false } });
    measuredBox.width = 3200; measuredBox.height = 1800;
    act(() => { for (const observer of MeasuredResizeObserver.live) observer.fire(); window.dispatchEvent(new Event("resize")); });
    expect(quality()).toMatchObject({ lowQualityActive: true, canvasDpr: 0.75,
      deviceSignals: { cssWidth: 3200, cssHeight: 1800, devicePixelRatio: 2, deviceMemoryGb: 32 },
      restoredQuality: { profile: "mobile", effectiveDpr: 0.75, cssWidth: 3200, cssHeight: 1800 },
      deviceQuality: { effectiveDpr: 0.75, cssWidth: 3200, cssHeight: 1800 } });
    fireEvent.click(screen.getByRole("button", { name: "초기 장면 복원" }));
    expect(quality()).toMatchObject({ documentAntialias: true, deviceQuality: { antialias: false, shadows: false } });
    samples(180, 0.08);
    expect(quality()).toMatchObject({ deviceQuality: { effectiveDpr: 0.75 }, adaptiveDprScale: 0.7, canvasDpr: 0.75 * 0.7 });
    view.rerender(<Editor sessionKey="scene" canvasKey={1} />);
    expect(quality()).toMatchObject({ lowQualityActive: true, adaptiveDprScale: 1, canvasDpr: 0.75, deviceQuality: { antialias: false } });
    samples(180, 0.08); samples(1500, 1 / 120);
    expect(quality()).toMatchObject({ lowQualityActive: true, adaptiveDprScale: 1, canvasDpr: 0.75 });
  });
  it("복구를 선택하지 않은 기존 정상 모드는 governor 재마운트 후 원래 품질로 돌아온다", () => {
    const view = render(<Editor sessionKey="scene" />); samples(180, 0.08);
    expect(quality()).toMatchObject({ lowQualityActive: false, deviceQuality: { effectiveDpr: 2 }, adaptiveDprScale: 0.7, canvasDpr: 1.4 });
    view.rerender(<Editor sessionKey="scene" canvasKey={1} />);
    expect(quality()).toMatchObject({ lowQualityActive: false, deviceQuality: { profile: "desktop", effectiveDpr: 2 }, adaptiveDprScale: 1, canvasDpr: 1.5 });
  });
  it("같은 화면에서 닫고 다시 열거나 다른 편집 세션을 열면 복구 상한을 해제한다", () => {
    const view = render(<Editor sessionKey="first" />);
    fireEvent.click(screen.getByRole("button", { name: "품질 낮춰 다시 열기" }));
    view.rerender(<Editor sessionKey={null} />); view.rerender(<Editor sessionKey="first" />);
    expect(quality()).toMatchObject({ lowQualityActive: false, deviceQuality: { profile: "desktop", effectiveDpr: 2 } });
    fireEvent.click(screen.getByRole("button", { name: "품질 낮춰 다시 열기" }));
    view.rerender(<Editor sessionKey="second" />);
    expect(quality()).toMatchObject({ lowQualityActive: false, deviceQuality: { profile: "desktop", effectiveDpr: 2 } });
  });
  it("이전 세션에 남은 복구 콜백은 새 세션의 품질을 제한하지 않는다", () => {
    const hook = renderHook(useStudioBg3dRecoveryQuality, { initialProps: "first" });
    const oldActivate = hook.result.current.activate; hook.rerender("second");
    act(oldActivate); expect(hook.result.current.active).toBe(false);
    act(hook.result.current.activate); expect(hook.result.current.active).toBe(true);
    act(oldActivate); expect(hook.result.current.active).toBe(true);
  });
});
