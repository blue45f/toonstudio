// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { DirectionalLight } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRemoteStudioSpatialPose,
  registerSpatialPoseTscrPublisher,
  registerSpatialPoseWebTransportSink,
  resetStudioSpatialPoseBridgeForTests,
  STUDIO_SPATIAL_POSE_THROTTLE_MS,
  type StudioSpatialPosePublishInput,
} from "../live/studio-live-spatial-pose-bridge";
import directionalShadowLightSource from "./StudioBg3dDirectionalShadowLight.tsx?raw";
import { studioBg3dLightAnglesToDirection } from "./studio-bg3d-light-direction";
import { fitStudioBg3dDirectionalShadowFrustum } from "./studio-bg3d-shadow-frustum";
import { StudioBg3dLightingStudio } from "./StudioBg3dLightingStudio";
import {
  packStudioBg3dLightRigScalarParam,
  publishLocalStudioBg3dLightRigPose,
  STUDIO_BG3D_LIGHT_RIG_SLOT_FILL_BIT,
  type StudioBg3dLiveLightRigPoseSyncOptions,
  unpackStudioBg3dLightRigScalarParam,
  useStudioBg3dLiveLightRigPoseSync,
} from "./useStudioBg3dLiveLightRigPoseSync";

import type { StudioBg3dLightingSettings } from "./studio-bg3d-scene-document";

function createManualRafHarness(initialMs = 1_000) {
  let nowMs = initialMs;
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  const rafSpy = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    const id = nextId++;
    pending.set(id, cb);
    return id;
  });
  const cafSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => {
    pending.delete(id);
  });
  return {
    get nowMs() { return nowMs; },
    setNowMs(next: number) { nowMs = next; },
    get pendingCount() { return pending.size; },
    rafSpy,
    cafSpy,
    advanceFrame(dtMs: number) {
      nowMs += dtMs;
      const entries = [...pending.entries()];
      pending.clear();
      for (const [, cb] of entries) cb(nowMs);
    },
    restore() {
      nowSpy.mockRestore();
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    },
  };
}

const ID_Q = { x: 0, y: 0, z: 0, w: 1 } as const;
const dispatchLightPose = (
  actorId: number,
  sequence: number,
  position: { x: number; y: number; z: number },
  scalarParam: number,
  kind: "light-rig" | "gizmo-transform" = "light-rig",
) => dispatchRemoteStudioSpatialPose({ kind, actorId, sequence, position, quaternion: ID_Q, scalarParam });

function mountKeyLightPreview() {
  const light = new DirectionalLight("#ffffff", 1.25);
  const fit = fitStudioBg3dDirectionalShadowFrustum({
    bounds: { min: [-2, 0, -2], max: [2, 2, 2] }, direction: [0, 1, 0], mapSize: 512,
  });
  light.position.set(...fit.position);
  light.shadow.camera.up.set(...fit.cameraUp);
  const invalidate = vi.fn();
  const capture = vi.fn();
  const options: StudioBg3dLiveLightRigPoseSyncOptions = {
    slot: "key", lightRef: { current: light }, fit, intensity: light.intensity, castShadow: true, invalidate, enabled: true,
  };
  const hook = renderHook((props: StudioBg3dLiveLightRigPoseSyncOptions) => {
    const sync = useStudioBg3dLiveLightRigPoseSync(props);
    useLayoutEffect(() => {
      if (!props.enabled) capture(light.position.toArray(), light.intensity, light.shadow.camera.up.toArray());
    }, [props.enabled]);
    return sync;
  }, { initialProps: options });
  const receive = (sequence: number, intensity: number) => act(() => {
    dispatchLightPose(99, sequence, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", intensity));
  });
  return { ...hook, options, light, receive, invalidate, capture };
}

afterEach(() => {
  cleanup();
  resetStudioSpatialPoseBridgeForTests();
  vi.restoreAllMocks();
});

describe("useStudioBg3dLiveLightRigPoseSync", () => {
  it("촬영을 시작하는 프레임에 주광과 그림자를 복원하고 이전 프레임이 새 미리보기를 덮지 않게 한다", () => {
    const raf = createManualRafHarness();
    const { options, light, receive, rerender, unmount, capture, invalidate } = mountKeyLightPreview();
    try {
      receive(1, 2.5);
      expect(light.position.toArray()).not.toEqual(options.fit.position);
      expect(light.shadow.camera.up.toArray()).not.toEqual(options.fit.cameraUp);
      receive(2, 3);
      const lateFrame = raf.rafSpy.mock.calls.at(-1)?.[0];
      expect(lateFrame).toBeTypeOf("function");
      light.shadow.needsUpdate = false;
      rerender({ ...options, enabled: false });
      expect(capture).toHaveBeenCalledWith(options.fit.position, 1.25, options.fit.cameraUp);
      expect(light.shadow.needsUpdate).toBe(true);
      expect(raf.pendingCount).toBe(0);
      receive(3, 4);
      expect(light.intensity).toBe(1.25);

      rerender(options);
      receive(4, 4);
      receive(5, 5);
      invalidate.mockClear();
      act(() => { lateFrame?.(raf.nowMs + 30); });
      expect(invalidate).not.toHaveBeenCalled();
      expect(raf.pendingCount).toBe(1);
      act(() => raf.advanceFrame(16));
      expect(light.intensity).toBeGreaterThan(4);
    } finally {
      unmount();
      raf.restore();
    }
  });

  it("마지막 유효한 조명 수신부터 2초 후 원복하고 취소·언마운트 시 타이머를 해제한다", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { options, light, receive, result, unmount } = mountKeyLightPreview();
    try {
      const initialTimers = vi.getTimerCount();
      receive(1, 2);
      act(() => { vi.advanceTimersByTime(1_500); });
      receive(2, 4);
      act(() => { vi.advanceTimersByTime(1_500); });
      expect(light.intensity).toBe(4);
      receive(-1, 8);
      act(() => { vi.advanceTimersByTime(500); });
      expect(light.position.toArray()).toEqual(options.fit.position);
      expect(light.intensity).toBe(1.25);
      expect(light.shadow.camera.up.toArray()).toEqual(options.fit.cameraUp);

      receive(3, 2);
      act(() => result.current.cancelRemotePreview());
      expect(light.intensity).toBe(1.25);
      expect(vi.getTimerCount()).toBe(initialTimers);
      receive(4, 3);
      expect(light.intensity).toBe(3);
      unmount();
      expect(light.intensity).toBe(1.25);
      expect(vi.getTimerCount()).toBe(initialTimers);
    } finally {
      vi.useRealTimers();
    }
  });

  it("문서가 바뀌면 최신 조명으로 돌아가고 보간 중 직접 수정한 세기를 보존한다", () => {
    const raf = createManualRafHarness();
    const { options, light, receive, rerender, unmount } = mountKeyLightPreview();
    try {
      receive(1, 4);
      const fit = fitStudioBg3dDirectionalShadowFrustum({
        bounds: { min: [-3, 0, -3], max: [3, 3, 3] }, direction: [1, 1, 0], mapSize: 512,
      });
      rerender({ ...options, fit, intensity: 1.8 });
      expect(light.position.toArray()).toEqual(fit.position);
      expect(light.shadow.camera.up.toArray()).toEqual(fit.cameraUp);
      expect(light.intensity).toBe(1.8);
      receive(2, 2.5);
      receive(3, 3);
      light.intensity = 1.6;
      act(() => raf.advanceFrame(16));
      expect(light.position.toArray()).toEqual(fit.position);
      expect(light.shadow.camera.up.toArray()).toEqual(fit.cameraUp);
      expect(light.intensity).toBe(1.6);
      expect(raf.pendingCount).toBe(0);
    } finally {
      unmount();
      raf.restore();
    }
  });

  it("bit 15(slot) + 하위 15비트(0.001 해상도 [0,20])로 scalarParam을 패킹·언패킹하고 범위 외 값을 거부한다", () => {
    expect(packStudioBg3dLightRigScalarParam("key", 1.25)).toBe(1_250);
    expect(unpackStudioBg3dLightRigScalarParam(1_250)).toEqual({ slot: "key", intensity: 1.25 });

    const packedFill = packStudioBg3dLightRigScalarParam("fill", 3.456);
    expect(packedFill).toBe(STUDIO_BG3D_LIGHT_RIG_SLOT_FILL_BIT | 3_456);
    expect(unpackStudioBg3dLightRigScalarParam(packedFill)).toEqual({ slot: "fill", intensity: 3.456 });

    expect(unpackStudioBg3dLightRigScalarParam(packStudioBg3dLightRigScalarParam("key", -5))).toEqual({ slot: "key", intensity: 0 });
    expect(unpackStudioBg3dLightRigScalarParam(packStudioBg3dLightRigScalarParam("fill", 99))).toEqual({ slot: "fill", intensity: 20 });
    expect(unpackStudioBg3dLightRigScalarParam(packStudioBg3dLightRigScalarParam("key", Number.NaN))).toEqual({ slot: "key", intensity: 0 });

    for (const bad of [20_001, STUDIO_BG3D_LIGHT_RIG_SLOT_FILL_BIT | 20_001, 0xffff, -1, 1.5, Number.NaN]) {
      expect(unpackStudioBg3dLightRigScalarParam(bad)).toBeNull();
    }
  });

  it("활성 전송 시에만 정규화 방향·단위 쿼터니언·33ms 스로틀로 light-rig 포즈를 발행하고 LightingStudio 슬라이더와 연동된다", () => {
    const sampleLight = { color: "#fff0d2", direction: [3, 4, 0] as const, intensity: 1.5, castsShadow: true };
    expect(publishLocalStudioBg3dLightRigPose("key", sampleLight, 100)).toBe(false);

    const published: StudioSpatialPosePublishInput[] = [];
    const registerCapture = () =>
      registerSpatialPoseTscrPublisher((input) => {
        published.push({
          kind: input.kind,
          position: { ...input.position },
          quaternion: { ...input.quaternion },
          scalarParam: input.scalarParam,
        });
        return true;
      });
    registerCapture();

    expect(publishLocalStudioBg3dLightRigPose("key", sampleLight, 100)).toBe(true);
    expect(published).toHaveLength(1);
    expect(published[0]?.kind).toBe("light-rig");
    expect(published[0]?.position.x).toBeCloseTo(0.6, 6);
    expect(published[0]?.position.y).toBeCloseTo(0.8, 6);
    expect(published[0]?.position.z).toBeCloseTo(0, 6);
    expect(published[0]?.quaternion).toEqual(ID_Q);
    expect(published[0]?.scalarParam).toBe(packStudioBg3dLightRigScalarParam("key", 1.5));

    // 33ms 스로틀 적용 및 영벡터·비유한 값 거부
    expect(publishLocalStudioBg3dLightRigPose("fill", { ...sampleLight, intensity: 2.0 }, 110)).toBe(false);
    expect(
      publishLocalStudioBg3dLightRigPose("fill", { ...sampleLight, intensity: 2.0 }, 100 + STUDIO_SPATIAL_POSE_THROTTLE_MS),
    ).toBe(true);
    expect(published[1]?.scalarParam).toBe(packStudioBg3dLightRigScalarParam("fill", 2.0));
    expect(publishLocalStudioBg3dLightRigPose("key", { ...sampleLight, direction: [0, 0, 0] }, 300)).toBe(false);
    expect(publishLocalStudioBg3dLightRigPose("key", { ...sampleLight, direction: [Number.NaN, 1, 0] }, 350)).toBe(false);
    expect(publishLocalStudioBg3dLightRigPose("key", { ...sampleLight, intensity: Number.POSITIVE_INFINITY }, 400)).toBe(false);
    expect(published).toHaveLength(2);

    // StudioBg3dLightingStudio 슬라이더 드래그 연동
    resetStudioSpatialPoseBridgeForTests();
    published.length = 0;
    registerCapture();
    const lighting: StudioBg3dLightingSettings = {
      ambientColor: "#dbe5f0",
      ambientIntensity: 0.58,
      key: { color: "#fff0d2", direction: studioBg3dLightAnglesToDirection({ azimuthDeg: 38, elevationDeg: 48 }), intensity: 1.25, castsShadow: true },
      fill: { color: "#b9cfee", direction: studioBg3dLightAnglesToDirection({ azimuthDeg: -132, elevationDeg: 28 }), intensity: 0.38, castsShadow: false },
    };
    render(
      <StudioBg3dLightingStudio lighting={lighting} exposure={1} onUpdateLighting={vi.fn()} onUpdateExposure={vi.fn()} />,
    );
    fireEvent.change(screen.getByRole("slider", { name: /^키 라이트 방위각/u }), { target: { value: "90" } });
    expect(published).toHaveLength(1);
    expect(published[0]?.kind).toBe("light-rig");
    expect(unpackStudioBg3dLightRigScalarParam(published[0]!.scalarParam)).toEqual({ slot: "key", intensity: 1.25 });
  });

  it("슬롯이 일치하는 타 액터 light-rig 포즈만 120Hz 수요 구동 보간으로 DirectionalLight에 적용하고 유휴 rAF·리렌더 0회를 유지한다", () => {
    const light = new DirectionalLight("#ffffff", 1.25);
    const lightRef = { current: light };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(1_000);
    const fit = fitStudioBg3dDirectionalShadowFrustum({
      bounds: { min: [-2, 0, -2], max: [2, 3, 2] },
      direction: [0, 1, 0],
      mapSize: 1_024,
    });
    const dist = Math.hypot(fit.position[0] - fit.target[0], fit.position[1] - fit.target[1], fit.position[2] - fit.target[2]);
    light.position.set(...fit.position);
    light.shadow.needsUpdate = false;
    let renderCount = 0;

    const { unmount } = renderHook(() => {
      renderCount += 1;
      return useStudioBg3dLiveLightRigPoseSync({
        slot: "key", lightRef, fit, intensity: 1.25, castShadow: true, invalidate, enabled: true, localActorId: 42,
      });
    });
    const updateMatrixSpy = vi.spyOn(light, "updateMatrixWorld");

    try {
      // 본인 에코·fill 슬롯·다른 kind·영벡터·범위 외 scalarParam 무시
      act(() => {
        dispatchLightPose(42, 1, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", 2.0));
        dispatchLightPose(99, 1, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("fill", 2.0));
        dispatchLightPose(99, 2, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", 2.0), "gizmo-transform");
        dispatchLightPose(99, 3, { x: 0, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", 2.0));
        dispatchLightPose(99, 4, { x: 1, y: 0, z: 0 }, 25_000);
      });
      expect(invalidate).not.toHaveBeenCalled();

      // 최초 유효 샘플 즉시 스냅(rAF 0)
      act(() => dispatchLightPose(99, 5, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", 2.5)));
      expect(light.position.x).toBeCloseTo(fit.target[0] + dist, 4);
      expect(light.position.y).toBeCloseTo(fit.target[1], 4);
      expect(light.intensity).toBeCloseTo(2.5, 4);
      expect(light.shadow.needsUpdate).toBe(true);
      expect(updateMatrixSpy).toHaveBeenCalledWith(true);
      expect(invalidate).toHaveBeenCalledTimes(1);
      expect(raf.pendingCount).toBe(0);

      // 후속 샘플 rAF 보간 -> 유한 수렴 -> 유휴 rAF 0, React 리렌더 0
      raf.setNowMs(1_300);
      act(() => dispatchLightPose(99, 6, { x: 0, y: 1, z: 0 }, packStudioBg3dLightRigScalarParam("key", 3.2)));
      expect(raf.pendingCount).toBe(1);
      act(() => raf.advanceFrame(8));
      expect(light.intensity).toBeGreaterThan(2.5);
      expect(light.intensity).toBeLessThan(3.2);

      let ticks = 0;
      while (raf.pendingCount > 0 && ticks < 60) {
        act(() => raf.advanceFrame(16));
        ticks += 1;
      }
      expect(raf.pendingCount).toBe(0);
      expect(light.position.y).toBeCloseTo(fit.target[1] + dist, 3);
      expect(light.intensity).toBeCloseTo(3.2, 3);
      expect(renderCount).toBe(1);
    } finally {
      unmount();
      raf.restore();
    }
  });

  it("slot 미지정 비활성·정본 fit/intensity 변경·숨김(visibilitychange)·비-rAF 환경 가드를 모두 준수한다", () => {
    const light = new DirectionalLight("#ffffff", 1.0);
    const lightRef = { current: light };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(2_000);
    const fitA = fitStudioBg3dDirectionalShadowFrustum({ bounds: { min: [-2, 0, -2], max: [2, 2, 2] }, direction: [0, 1, 0], mapSize: 512 });
    const fitB = fitStudioBg3dDirectionalShadowFrustum({ bounds: { min: [-3, 0, -3], max: [3, 3, 3] }, direction: [0.5, 1, 0.2], mapSize: 512 });

    // slot 미지정 시 완전 비활성
    const inactive = renderHook(() =>
      useStudioBg3dLiveLightRigPoseSync({ lightRef, fit: fitA, intensity: 1.0, castShadow: false, invalidate, enabled: true }),
    );
    act(() => dispatchLightPose(88, 1, { x: 0, y: 0, z: 1 }, packStudioBg3dLightRigScalarParam("key", 4.0)));
    expect(invalidate).not.toHaveBeenCalled();
    inactive.unmount();

    const { rerender, unmount } = renderHook(
      ({ fit, intensity, enabled }: { fit: typeof fitA; intensity: number; enabled: boolean }) =>
        useStudioBg3dLiveLightRigPoseSync({
          slot: "fill", lightRef, fit, intensity, castShadow: false, invalidate, enabled, localActorId: 10,
        }),
      { initialProps: { fit: fitA, intensity: 1.0, enabled: true } },
    );

    const startInterpolating = (seq: number) => {
      act(() => dispatchLightPose(50, seq, { x: 0, y: 0, z: 1 }, packStudioBg3dLightRigScalarParam("fill", 1.0)));
      raf.setNowMs(raf.nowMs + 300);
      act(() => dispatchLightPose(50, seq + 1, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("fill", 1.8)));
      expect(raf.pendingCount).toBe(1);
    };

    const hiddenDesc = Object.getOwnPropertyDescriptor(document, "hidden");
    const visDesc = Object.getOwnPropertyDescriptor(document, "visibilityState");
    try {
      startInterpolating(1);
      rerender({ fit: fitB, intensity: 1.0, enabled: true });
      expect(raf.pendingCount).toBe(0);
      expect(raf.cafSpy).toHaveBeenCalledTimes(1);

      startInterpolating(3);
      rerender({ fit: fitB, intensity: 1.5, enabled: true });
      expect(raf.pendingCount).toBe(0);
      expect(raf.cafSpy).toHaveBeenCalledTimes(2);

      // visibilityState === "hidden" -> 일시정지 + rAF 취소 + 숨김 수신 무시
      startInterpolating(5);
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(raf.pendingCount).toBe(0);
      expect(raf.cafSpy).toHaveBeenCalledTimes(3);
      expect(light.position.toArray()).toEqual(fitB.position);
      expect(light.intensity).toBe(1.5);

      const invBeforeHidden = invalidate.mock.calls.length;
      act(() => dispatchLightPose(50, 7, { x: 0, y: 1, z: 0 }, packStudioBg3dLightRigScalarParam("fill", 2.2)));
      expect(invalidate).toHaveBeenCalledTimes(invBeforeHidden);

      // castShadow=false & 비-rAF 환경 즉시 수렴
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      light.shadow.needsUpdate = false;
      raf.restore();
      const origRaf = globalThis.requestAnimationFrame;
      (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = undefined;
      try {
        act(() => {
          dispatchLightPose(50, 8, { x: 0, y: 0, z: 1 }, packStudioBg3dLightRigScalarParam("fill", 1.2));
          dispatchLightPose(50, 9, { x: 0, y: 1, z: 0 }, packStudioBg3dLightRigScalarParam("fill", 2.1));
        });
        expect(light.intensity).toBeCloseTo(2.1, 4);
        expect(light.shadow.needsUpdate).toBe(false);
      } finally {
        (globalThis as unknown as { requestAnimationFrame: typeof origRaf }).requestAnimationFrame = origRaf;
      }
    } finally {
      if (hiddenDesc) Object.defineProperty(document, "hidden", hiddenDesc);
      else delete (document as unknown as Record<string, unknown>).hidden;
      if (visDesc) Object.defineProperty(document, "visibilityState", visDesc);
      else delete (document as unknown as Record<string, unknown>).visibilityState;
      unmount();
      raf.restore();
    }
  });

  it("H-7/M-11 회귀: 숫자가 동일한 새 fit 객체 참조로 리렌더해도 활성 120Hz rAF 보간을 취소하지 않고, 값 변경과 이중 전송 자기 에코만 차단한다", () => {
    const light = new DirectionalLight("#ffffff", 1.0);
    const lightRef = { current: light };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(4_000);
    const fitA = fitStudioBg3dDirectionalShadowFrustum({
      bounds: { min: [-2, 0, -2], max: [2, 2, 2] },
      direction: [0, 1, 0],
      mapSize: 1_024,
    });
    const cloneFitSameValues = () => ({
      ...fitA,
      position: [...fitA.position] as [number, number, number],
      target: [...fitA.target] as [number, number, number],
      cameraUp: [...fitA.cameraUp] as [number, number, number],
    });

    const unregisterWt = registerSpatialPoseWebTransportSink({
      actorId: 777,
      sendBinaryPose: () => true,
    });
    const unregisterTscr = registerSpatialPoseTscrPublisher(() => true, 888);

    const { rerender, unmount } = renderHook(
      ({ fit, intensity }: { fit: typeof fitA; intensity: number }) =>
        useStudioBg3dLiveLightRigPoseSync({
          slot: "key",
          lightRef,
          fit,
          intensity,
          castShadow: true,
          invalidate,
          enabled: true,
          localActorId: null,
        }),
      { initialProps: { fit: fitA, intensity: 1.0 } },
    );

    try {
      // M-11: localActorId prop이 null이어도 WebTransport/TSCR 브리지에 등록된 로컬 액터 에코를 차단한다
      act(() => {
        dispatchLightPose(777, 1, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", 3.0));
        dispatchLightPose(888, 2, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", 3.0));
      });
      expect(invalidate).not.toHaveBeenCalled();

      // 원격 120Hz 보간 시작
      act(() => dispatchLightPose(999, 1, { x: 0, y: 0, z: 1 }, packStudioBg3dLightRigScalarParam("key", 1.2)));
      raf.setNowMs(4_300);
      act(() => dispatchLightPose(999, 2, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", 2.4)));
      expect(raf.pendingCount).toBe(1);

      // H-7: 값이 완전히 동일한 새 fit 객체 참조로 여러 번 리렌더해도 rAF 보간이 취소되지 않는다
      const cafBefore = raf.cafSpy.mock.calls.length;
      rerender({ fit: cloneFitSameValues(), intensity: 1.0 });
      rerender({ fit: cloneFitSameValues(), intensity: 1.0 });
      expect(raf.pendingCount).toBe(1);
      expect(raf.cafSpy).toHaveBeenCalledTimes(cafBefore);

      // 다음 프레임 보간이 끊기지 않고 정상 진행된다
      act(() => raf.advanceFrame(8));
      expect(light.intensity).toBeGreaterThan(1.2);
      expect(light.intensity).toBeLessThan(2.4);

      // fit.position 숫자 값이 실제로 바뀌면 즉시 원격 미리보기를 취소한다
      const fitMoved = {
        ...cloneFitSameValues(),
        position: [fitA.position[0] + 1, fitA.position[1], fitA.position[2]] as [number, number, number],
      };
      rerender({ fit: fitMoved, intensity: 1.0 });
      expect(raf.pendingCount).toBe(0);
      expect(raf.cafSpy).toHaveBeenCalledTimes(cafBefore + 1);

      // 다시 보간을 시작한 뒤 intensity 값 변경 시에도 즉시 취소된다
      raf.setNowMs(4_600);
      act(() => dispatchLightPose(999, 3, { x: 0, y: 1, z: 0 }, packStudioBg3dLightRigScalarParam("key", 1.4)));
      raf.setNowMs(4_900);
      act(() => dispatchLightPose(999, 4, { x: 1, y: 0, z: 0 }, packStudioBg3dLightRigScalarParam("key", 2.8)));
      expect(raf.pendingCount).toBe(1);
      rerender({ fit: fitMoved, intensity: 1.75 });
      expect(raf.pendingCount).toBe(0);
      expect(raf.cafSpy).toHaveBeenCalledTimes(cafBefore + 2);

      // StudioBg3dDirectionalShadowLight.tsx도 객체 참조 fit 대신 원시 필드 의존성을 사용한다
      expect(directionalShadowLightSource).toContain("fitPosX");
      expect(directionalShadowLightSource).toContain("fitMapSize");
      expect(directionalShadowLightSource).not.toMatch(/\},\s*\[fit,\s*intensity/u);
    } finally {
      unregisterWt();
      unregisterTscr();
      unmount();
      raf.restore();
    }
  });
});
