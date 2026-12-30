// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioBg3dSkpInteractionState } from "../contracts/studio-bg3d-skp-interaction-state";
import { StudioBg3dSkpInteractionPanel } from "./StudioBg3dSkpInteractionPanel";
import { useStudioBg3dSkpInteractionRuntime } from "./useStudioBg3dSkpInteractionRuntime";
import type { StudioBg3dSkpInteractionPorts } from "./useStudioBg3dSkpInteractions";
import { STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";

const frame = vi.hoisted(() => ({ tick: null as ((state: { invalidate(): void }, delta: number) => void) | null, gl: {} }));
vi.mock("@react-three/fiber", () => ({
  useFrame: (tick: NonNullable<typeof frame.tick>) => { frame.tick = tick; },
  useThree: (select: (state: { gl: object }) => unknown) => select({ gl: frame.gl }),
}));
afterEach(() => { cleanup(); frame.tick = null; frame.gl = {}; });

describe("구성요소 패널 입력", () => {
  it("화면 조작·다음 상태·초기화를 실제 typed 포트로 전달하고 지원 불가 사유를 표시한다", () => {
    const ports: StudioBg3dSkpInteractionPorts = { enabled: false, busy: false, notice: null,
      rows: [{ instanceId: "door", path: "0.1", label: "현관문", clicks: 1, unsupported: null },
        { instanceId: "door", path: "0.2", label: "창문", clicks: 0, unsupported: "속성 참조 수식은 지원하지 않아요." }],
      setEnabled: vi.fn(), step: vi.fn(), pick: vi.fn(() => false) };
    const view = render(<StudioBg3dSkpInteractionPanel ports={ports} />);
    fireEvent.click(screen.getByText("구성요소 상태 조작"));
    fireEvent.click(screen.getByRole("checkbox")); expect(ports.setEnabled).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "다음 상태" })); expect(ports.step).toHaveBeenCalledWith("door", "0.1");
    fireEvent.click(screen.getByRole("button", { name: "원래 상태" })); expect(ports.step).toHaveBeenCalledWith("door", "0.1", true);
    expect(screen.getByText("속성 참조 수식은 지원하지 않아요.")).toBeTruthy();
    view.rerender(<StudioBg3dSkpInteractionPanel ports={{ ...ports, busy: true, notice: "출력 중이에요." }} />);
    expect((screen.getByRole("button", { name: "다음 상태" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("출력 중이에요.");
  });
});

interface RuntimeProps { state: StudioBg3dSkpInteractionState | undefined; capturing: boolean; incompatible?: boolean }
function roots() {
  const cache = new THREE.Group(), component = new THREE.Group();
  component.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY] = { version: 1, path: "0.1", definitionName: "문", guid: "", tag: "", hidden: false,
    properties: { onclick: 'ANIMATESLOW("RotZ",0,90)', rotz: "0" } };
  cache.add(component); const owned = cache.clone(true), part = owned.children[0];
  if (!part) throw new Error("소유 구성요소 없음");
  return { cache, component, owned, part };
}
const OPEN_STATE: StudioBg3dSkpInteractionState = { version: 1, components: [{ path: "0.1", clicks: 1 }] };

describe("실제 React 소유 클론과 프레임 루프", () => {
  it("일반 GLB는 포즈를 바꾸거나 촬영을 반복해도 구성요소 경계 측정과 화면 갱신을 요청하지 않는다", () => {
    const actor = new THREE.Group().add(new THREE.Bone());
    const scan = vi.spyOn(actor, "traverse");
    const invalidate = vi.fn();
    type Props = { root: THREE.Group | undefined; capturing: boolean; posed: boolean };
    const initialProps: Props = { root: undefined, capturing: false, posed: false };
    const view = renderHook(({ root, capturing, posed }: Props) =>
      useStudioBg3dSkpInteractionRuntime(root, undefined, capturing, posed), { initialProps });
    expect(view.result.current).toEqual({ status: "pending", boundsRevision: 0 });
    for (const posed of [false, true, false]) {
      for (const capturing of [false, true, false]) {
        view.rerender({ root: actor, capturing, posed });
        act(() => frame.tick?.({ invalidate }, 0.1));
        expect(view.result.current).toEqual({ status: "ready", boundsRevision: 0 });
      }
    }
    expect(scan).toHaveBeenCalledOnce();
    expect(invalidate).not.toHaveBeenCalled();
    view.rerender({ root: new THREE.Group(), capturing: false, posed: false });
    expect(view.result.current).toEqual({ status: "ready", boundsRevision: 0 });
  });

  it("보간 중 일반 GLB로 교체하면 원본을 복구하고 잘못된 단계는 거부한 뒤 초기화한다", () => {
    const f = roots(), ordinary = new THREE.Group();
    type Props = { root: THREE.Group; state?: StudioBg3dSkpInteractionState };
    const initialProps: Props = { root: f.owned };
    const view = renderHook(({ root, state }: Props) =>
      useStudioBg3dSkpInteractionRuntime(root, state, false), { initialProps });
    view.rerender({ root: f.owned, state: OPEN_STATE });
    const invalidate = vi.fn();
    act(() => frame.tick?.({ invalidate }, 0.1));
    expect(invalidate).toHaveBeenCalledOnce();
    expect(f.part.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0);
    const before = view.result.current.boundsRevision;
    view.rerender({ root: ordinary });
    expect(f.part.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    act(() => frame.tick?.({ invalidate }, 0.2));
    expect(invalidate).toHaveBeenCalledOnce();
    expect(view.result.current).toEqual({ status: "ready", boundsRevision: before });
    view.rerender({ root: ordinary, state: OPEN_STATE });
    expect(view.result.current.status).toBe("failed");
    view.rerender({ root: ordinary });
    expect(view.result.current).toEqual({ status: "ready", boundsRevision: before });
    view.rerender({ root: f.owned, state: OPEN_STATE });
    expect(view.result.current.status).toBe("ready");
    expect(f.part.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(Math.PI / 2);
  });

  it("구성요소의 보간이 끝난 프레임에만 경계를 다시 측정한다", () => {
    const f = roots(), invalidate = vi.fn();
    const initialProps: RuntimeProps = { state: undefined, capturing: false };
    const view = renderHook(({ state, capturing }: RuntimeProps) =>
      useStudioBg3dSkpInteractionRuntime(f.owned, state, capturing), { initialProps });
    const before = view.result.current.boundsRevision;
    view.rerender({ state: OPEN_STATE, capturing: false });
    act(() => frame.tick?.({ invalidate }, 0.1));
    expect(view.result.current.boundsRevision).toBe(before);
    act(() => frame.tick?.({ invalidate }, 10));
    expect(view.result.current.boundsRevision).toBe(before + 1);
    act(() => frame.tick?.({ invalidate }, 0.1));
    expect(view.result.current.boundsRevision).toBe(before + 1);
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it("현재 클릭은 보간하고 출력·undo·재열기·unmount는 확정 상태를 보존한다", () => {
    const f = roots();
    const view = renderHook((props: RuntimeProps) => useStudioBg3dSkpInteractionRuntime(f.owned, props.state, props.capturing),
      { initialProps: { state: undefined, capturing: false } as RuntimeProps });
    expect(view.result.current.status).toBe("ready");
    view.rerender({ state: OPEN_STATE, capturing: false });
    act(() => frame.tick?.({ invalidate: vi.fn() }, 0.2));
    expect(f.part.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0);
    const before = view.result.current.boundsRevision;
    view.rerender({ state: OPEN_STATE, capturing: true });
    expect(view.result.current.boundsRevision).toBe(before + 1);
    const target = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    expect(f.part.quaternion.angleTo(target)).toBeLessThan(1e-7);
    view.rerender({ state: undefined, capturing: false });
    expect(view.result.current.boundsRevision).toBe(before + 2);
    expect(f.part.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    view.unmount();
    const reopened = renderHook(() => useStudioBg3dSkpInteractionRuntime(f.owned, OPEN_STATE, false));
    expect(reopened.result.current.status).toBe("ready"); expect(f.part.quaternion.angleTo(target)).toBeLessThan(1e-7);
    reopened.unmount(); expect(f.part.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(f.component.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  });

  it("없는 구성요소나 리깅 충돌은 출력 준비 완료로 보고하지 않는다", () => {
    const f = roots();
    const view = renderHook((props: RuntimeProps) => useStudioBg3dSkpInteractionRuntime(f.owned, props.state, props.capturing, props.incompatible),
      { initialProps: { state: { version: 1, components: [{ path: "0.9", clicks: 1 }] }, capturing: false } as RuntimeProps });
    expect(view.result.current.status).toBe("failed");
    view.rerender({ state: OPEN_STATE, capturing: false, incompatible: true });
    expect(view.result.current.status).toBe("failed"); expect(f.part.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    view.rerender({ state: OPEN_STATE, capturing: true, incompatible: false });
    expect(view.result.current.status).toBe("ready"); view.unmount();
  });
});
