// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StageActorDetailTools, StageReturnToView } from "./StudioStageActorDetailView";
import { useStageActorDetailMemory, useStageActorDetailView, type StageActorDetailMemory } from "./useStageActorDetailView";
import { useStudioBg3dCameraFrameLock } from "./useStudioBg3dCameraFrameLock";
import * as detailResolver from "./studio-bg3d-actor-detail";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StageCameraLensState } from "./studio-unified-stage-inspector-types";

const language = useI18n.getState().lang;
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: language });
  vi.restoreAllMocks();
});

const original: StudioBg3dCameraSettings = {
  position: [-3, 1.6, 4], target: [0.4, 1, 0.5], fovDegrees: 42, zoom: 1.1, projection: "orthographic",
  lensShift: [0.1, -0.05], twoPointLocked: true, nearClip: 0.08, up: [0, 1, 0],
};
const face: StudioBg3dCameraSettings = { ...original, position: [0, 1.6, 1], target: [0, 1.6, 0], orthographicHeight: 0.42 };
const hand: StudioBg3dCameraSettings = { ...face, position: [0.4, 1, 1], target: [0.4, 1, 0], orthographicHeight: 0.28 };
type Host = Parameters<typeof useStageActorDetailView>[0];

function setup() {
  let view: StageCameraLensState = { ...original };
  const updateCameraLens = vi.fn<NonNullable<Host["updateCameraLens"]>>(patch => {
    view = { ...view, ...patch(view) };
    return true;
  });
  const h: Host = { open: true, sharedStageSessionScopeKey: "project", cutDocumentKey: "panel", updateCameraLens };
  const applied = vi.fn();
  const resolve = vi.spyOn(detailResolver, "resolveStageActorDetail");
  return { h, applied, updateCameraLens, resolve, current: () => view };
}

describe("장면에서 인물의 세부 구도를 살펴보기", () => {
  it("얼굴 정면을 찾은 경우에만 선택 인물이 들고 있는 소품을 표시에서 빼고 분리 시 해제한다", () => {
    const { h, resolve, applied } = setup();
    const actor = { id: "actor", modelId: "lead" };
    const flower = { id: "flower", modelId: "bouquet", parentId: "actor", handGrip: { side: "left" as const } };
    const hidden = { ...flower, id: "cup", visible: false, handGrip: { side: "right" as const } };
    const other = { ...flower, id: "other", parentId: "friend" };
    const initialProps: Host = { ...h, selectedCustomModel: actor, primitiveObjectsRef: { current: new Map() },
      customModels: [actor, flower, hidden, other] };
    resolve.mockReturnValueOnce({ ok: true, original, camera: face, angleApplied: false })
      .mockReturnValue({ ok: true, original, camera: face, angleApplied: true });
    const { result, rerender } = renderHook((host: Host) => {
      const frame = useStudioBg3dCameraFrameLock("page");
      return { frame, detail: useStageActorDetailView({ ...host, ...frame }, false, applied) };
    }, { initialProps });
    act(() => { result.current.frame.setAssistantStep("arrange"); });
    for (const [align, omitted] of [[true, false], [true, true], [false, false], [true, true]] as const) {
      act(() => { result.current.detail.focus("headshot", align); });
      const preview = result.current.frame.actorDetailPreview;
      expect(result.current.detail.facePropsHidden).toBe(omitted);
      if (omitted) expect(preview?.portrait).toMatchObject({ actorId: actor.id, propIds: [flower.id] });
      else expect(preview?.portrait).toBeUndefined();
    }
    rerender({ ...initialProps, customModels: [actor, other] });
    expect(result.current.frame.actorDetailPreview).toBeNull();
    expect(result.current.detail.restore).not.toBeNull();
    expect(result.current.detail.facePropsHidden).toBe(false);
  });

  it("얼굴을 돌리거나 취소하면 소품을 다시 보이고 최초 구도로 돌아갈 수 있다", () => {
    const { h, resolve, applied, current, updateCameraLens } = setup();
    const joints = ["Spine1", "Neck", "Head", "LeftHandIndex1", "LeftEye"].map((name, i) => ({
      key: "skin-0:joint-" + i, parentKey: i === 1 || i === 2 ? "skin-0:joint-" + (i - 1) : null,
      name: "mixamorig:" + name,
    }));
    const phone = { id: "phone", modelId: "mobile", parentId: "actor", handGrip: { side: "left" as const } };
    const objects = { current: new Map() };
    const host = (changed = -1, weight = 1, sign = 1): Host => {
      const pose = { enabled: true, weight, joints: joints.map(({ key }, i) => ({
        jointKey: key, rotationOffset: i === changed ? [0.6 * sign, 0, 0, 0.8 * sign] as const : [0, 0, 0, 1] as const,
      })) };
      const actor = { id: "actor", modelId: "lead", pose };
      return { ...h, selectedCustomModel: actor, selectedModelJoints: joints,
        customModels: [actor, phone], primitiveObjectsRef: objects };
    };
    resolve.mockReturnValue({ ok: true, original, camera: face, angleApplied: true });
    const { result, rerender } = renderHook((props: Host) => useStageActorDetailView(props, false, applied),
      { initialProps: host() });
    const focus = () => act(() => { expect(result.current.focus("headshot")).toBeNull(); });
    for (const joint of [0, 1, 2]) {
      focus();
      rerender(host(3));
      rerender(host(4));
      expect(result.current.facePropsHidden).toBe(true);
      rerender(host(joint));
      expect(result.current.activeShot).toBeNull();
      expect(result.current.facePropsHidden).toBe(false);
      focus();
      rerender(host(joint, 1, -1));
      expect(result.current.facePropsHidden).toBe(true);
      rerender(host(joint, 0.5));
      expect(result.current.facePropsHidden).toBe(false);
      focus();
      rerender(host());
      expect(result.current.facePropsHidden).toBe(false);
      expect(result.current.activeShot).toBeNull();
    }
    expect(updateCameraLens).toHaveBeenCalledTimes(9);
    act(() => { expect(result.current.restore?.()).toBe(true); });
    expect(current()).toStrictEqual({ ...original, orthographicHeight: undefined });
  });

  it("다섯 상세 구도에서만 도구를 가리고 선택·이동·수동 구도 변경 뒤에도 최초 구도를 복원한다", () => {
    const { h, resolve, applied, updateCameraLens } = setup();
    let view = original;
    const ids = new Set(["actor"]);
    const actor = { id: "actor", modelId: "lead", position: [0, 0, 0] as const };
    const initialProps: Host = { ...h, selectedIds: ids, selectedCustomModel: actor, transformMode: "translate",
      viewportApiRef: { current: { readFramingState: () => null, readView: () => view } } };
    updateCameraLens.mockImplementation(patch => {
      view = { ...view, ...patch({ ...view }) };
      return true;
    });
    resolve.mockReturnValue({ ok: true, original, camera: face });
    const { result, rerender } = renderHook((host: Host) => {
      const frame = useStudioBg3dCameraFrameLock("page");
      return { frame, detail: useStageActorDetailView({ ...host, ...frame }, false, applied) };
    }, { initialProps });
    act(() => {
      result.current.frame.setAssistantStep("arrange");
      result.current.frame.setCompositionGuideMode("ruleOfThirds");
    });
    for (const shot of ["figure", "sideView", "headshot", "leftHand", "rightHand"] as const) {
      act(() => { expect(result.current.detail.focus(shot, false)).toBeNull(); });
      expect(result.current.detail.activeShot).toBe(shot);
      expect(result.current.frame.actorDetailPreview?.shot).toBe(shot);
      expect(result.current.frame.hidePlacementTools).toBe(false);
      expect(result.current.frame.compositionGuideMode).toBe("ruleOfThirds");
    }
    expect(result.current.detail.activeHandAligned).toBe(false);
    view = hand;
    rerender({ ...initialProps, captureInFlightRef: { current: true } });
    expect(result.current.detail.activeShot).toBe("rightHand");
    view = { ...face, position: [1e-10, face.position[1], face.position[2]] };
    rerender(initialProps);
    expect(result.current.detail.activeShot).toBe("rightHand");
    view = hand;
    rerender(initialProps);
    expect(result.current.detail.activeShot).toBeNull();
    expect(result.current.frame.actorDetailPreview).toBeNull();
    for (const change of [
      { selectedIds: new Set(["prop"]) }, { selectedCustomModel: { ...actor, position: [1, 0, 0] as const } },
      { transformMode: "rotate" as const }, { placementActive: true },
    ]) {
      act(() => { result.current.detail.focus("figure"); });
      rerender({ ...initialProps, ...change });
      expect(result.current.frame.actorDetailPreview).toBeNull();
      rerender(initialProps);
      expect(result.current.detail.activeShot).toBeNull();
    }
    expect(updateCameraLens).toHaveBeenCalledTimes(9);
    act(() => { result.current.detail.focus("sideView"); });
    act(() => { result.current.frame.setAssistantStep(null); });
    expect(result.current.frame.actorDetailPreview).toBeNull();
    expect(result.current.detail.restore).not.toBeNull();
    act(() => { result.current.frame.setAssistantStep("arrange"); });
    expect(result.current.detail.activeShot).toBeNull();
    act(() => { result.current.detail.focus("sideView"); });
    act(() => { expect(result.current.detail.restore?.()).toBe(true); });
    expect(result.current.frame.actorDetailPreview).toBeNull();
    expect(view).toEqual(original);
    expect(ids).toEqual(new Set(["actor"]));
  });

  it("소품을 옮기거나 분리하면 해당 손의 표시만 풀고 구도 고정과 첫 복귀 위치를 유지한다", () => {
    const { h, resolve, applied, updateCameraLens, current } = setup();
    const actor = { id: "actor", modelId: "lead" };
    const phone = { id: "phone", modelId: "device", parentId: actor.id, handGrip: { side: "right" as const } };
    const switched = { ...phone, handGrip: { side: "left" as const } };
    const initialProps: Host = { ...h, selectedCustomModel: actor, customModels: [actor, phone] };
    const { result, rerender } = renderHook((host: Host) => {
      const frame = useStudioBg3dCameraFrameLock("page");
      return { frame, detail: useStageActorDetailView({ ...host, ...frame }, false, applied) };
    }, { initialProps });
    resolve.mockReturnValueOnce({ ok: true, original, camera: hand })
      .mockReturnValueOnce({ ok: true, original: hand, camera: face });
    act(() => { result.current.frame.setAssistantStep("arrange"); });
    act(() => { result.current.detail.focus("rightHand"); });
    act(() => { result.current.frame.setCameraFrameLocked(true); });
    expect(result.current.detail.activeShot).toBe("rightHand");
    rerender({ ...initialProps, customModels: [actor, switched] });
    expect(result.current.frame.actorDetailPreview).toBeNull();
    expect(result.current.frame.cameraFrameLocked).toBe(true);
    expect(result.current.detail.restore?.()).toBe(false);
    expect(updateCameraLens).toHaveBeenCalledOnce();
    expect(current()).toEqual(hand);
    act(() => { result.current.frame.setCameraFrameLocked(false); });
    act(() => { result.current.detail.focus("leftHand"); });
    expect(result.current.detail.activeShot).toBe("leftHand");
    rerender({ ...initialProps, customModels: [actor, { id: phone.id, modelId: phone.modelId }] });
    expect(result.current.frame.actorDetailPreview).toBeNull();
    expect(current()).toEqual(face);
    act(() => { expect(result.current.detail.restore?.()).toBe(true); });
    expect(current()).toStrictEqual({ ...original, orthographicHeight: undefined });
  });

  it("팔 길이만 바꿔도 이전 손 확대 표시를 풀고 처음 구도로 돌아갈 수 있다", () => {
    const { h, resolve, applied, updateCameraLens, current } = setup();
    const host = (armRatio: number): Host => {
      const actor = {
        id: "actor", modelId: "lead", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
        bodyProportions: { headScale: 1, legRatio: 1, torsoRatio: 1, shoulderRatio: 1, armRatio },
      } as const;
      return { ...h, selectedCustomModel: actor, customModels: [actor] };
    };
    const { result, rerender } = renderHook((props: Host) => {
      const frame = useStudioBg3dCameraFrameLock("page");
      return { frame, detail: useStageActorDetailView({ ...props, ...frame }, false, applied) };
    }, { initialProps: host(0.9) });
    resolve.mockReturnValue({ ok: true, original, camera: hand });
    act(() => { result.current.frame.setAssistantStep("arrange"); });
    act(() => { result.current.detail.focus("leftHand"); });
    rerender(host(0.9));
    expect(result.current.detail.activeShot).toBe("leftHand");
    rerender(host(1.12));
    expect(result.current.frame.actorDetailPreview).toBeNull();
    expect(result.current.detail.activeShot).toBeNull();
    expect(updateCameraLens).toHaveBeenCalledOnce();
    expect(current()).toEqual(hand);
    act(() => { expect(result.current.detail.restore?.()).toBe(true); });
    expect(current()).toStrictEqual({ ...original, orthographicHeight: undefined });
  });

  it("확대한 팔과 손목 회전만 추적하고 손가락·반대팔 편집과 얼굴 확대를 유지한다", () => {
    const { h, resolve, applied, updateCameraLens } = setup();
    resolve.mockReturnValue({ ok: true, original, camera: hand });
    const joints = ["LeftArm", "LeftForeArm", "LeftHand", "LeftHandIndex1", "RightHand"]
      .map((name, i) => ({ key: "skin-0:joint-" + i, name: "mixamorig:" + name }));
    const host = (changed: number): Host => {
      const pose = { enabled: true, weight: 1, joints: joints.map(({ key }, i) => ({
        jointKey: key, rotationOffset: i === changed ? [0.6, 0, 0, 0.8] as const : [0, 0, 0, 1] as const,
      })) };
      return { ...h, selectedCustomModel: { id: "actor", modelId: "lead", pose }, selectedModelJoints: joints };
    };
    const { result, rerender } = renderHook((props: Host) => useStageActorDetailView(props, false, applied),
      { initialProps: host(-1) });
    for (const index of [0, 1, 2]) {
      act(() => { result.current.focus("leftHand"); });
      rerender(host(3));
      rerender(host(4));
      expect(result.current.activeShot).toBe("leftHand");
      rerender(host(index));
      expect(result.current.activeShot).toBeNull();
      rerender(host(-1));
      expect(result.current.activeShot).toBeNull();
    }
    act(() => { result.current.focus("headshot"); });
    rerender(host(2));
    expect(result.current.activeShot).toBe("headshot");
    expect(updateCameraLens).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["ko", "옆모습 보기", "옆모습", "얼굴 크게 보기", "확대 전 구도로 돌아가기"],
    ["en", "Frame side view", "Side", "Frame face", "Return to framing before zoom"],
  ] as const)("%s에서 옆모습은 직접 누를 때만 적용하고 얼굴을 거쳐도 첫 구도로 돌아간다", (lang, label, text, faceLabel, backLabel) => {
    useI18n.setState({ lang });
    const { h, resolve, current, applied, updateCameraLens } = setup();
    const side: StudioBg3dCameraSettings = { ...face, position: [Math.sqrt(3), 1.6, 1] };
    resolve.mockReturnValueOnce({ ok: false, reason: "joint" })
      .mockReturnValueOnce({ ok: true, original, camera: side })
      .mockReturnValueOnce({ ok: true, original, camera: face });
    function Controls({ locked }: { locked: boolean }) {
      const detail = useStageActorDetailView({ ...h, cameraFrameLocked: locked }, false, applied);
      return <>
        <StageActorDetailTools detail={detail} locked={locked} />
        <StageReturnToView detail={detail} />
      </>;
    }
    const { rerender } = render(<Controls locked />);
    const button = () => screen.getByRole("button", { name: label });
    expect(button().textContent).toBe(text);
    expect(button().hasAttribute("disabled")).toBe(true);
    fireEvent.click(button());
    rerender(<Controls locked={false} />);
    expect(resolve).not.toHaveBeenCalled();
    fireEvent.click(button());
    expect(updateCameraLens).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: backLabel })).toBeNull();
    fireEvent.click(button());
    expect(resolve).toHaveBeenLastCalledWith(expect.anything(), "sideView", { handView: true, previous: undefined });
    expect(current()).toEqual(side);
    fireEvent.click(screen.getByRole("button", { name: faceLabel }));
    expect(resolve).toHaveBeenLastCalledWith(expect.anything(), "headshot", { handView: true, faceView: true, previous: { before: original, after: side } });
    expect(current()).toEqual(face);
    fireEvent.click(screen.getByRole("button", { name: backLabel }));
    expect(current()).toStrictEqual({ ...original, orthographicHeight: undefined });
    expect(applied).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["ko", "얼굴 크게 보기", "얼굴 정면", "왼손 크게 보기", "손등 맞춤"],
    ["en", "Frame face", "Face front", "Frame left hand", "Hand angle"],
  ] as const)("%s 얼굴과 손의 각도 설정이 독립적이고, 얼굴을 다시 열어도 내 선택을 기억한다", (lang, label, angle, left, handAngle) => {
    useI18n.setState({ lang });
    const { h, resolve, applied } = setup();
    resolve.mockReturnValueOnce({ ok: true, original, camera: face, angleApplied: false })
      .mockReturnValueOnce({ ok: true, original, camera: face, angleApplied: false })
      .mockReturnValueOnce({ ok: true, original, camera: hand, angleApplied: true })
      .mockReturnValueOnce({ ok: true, original, camera: face, angleApplied: false });
    function Controls() {
      return <StageActorDetailTools locked={false} detail={useStageActorDetailView(h, false, applied)} />;
    }
    render(<Controls />);
    const button = (name: string) => screen.getByRole("button", { name });
    fireEvent.click(button(label));
    expect(button(angle).getAttribute("aria-pressed")).toBe("true");
    expect(button(angle).getAttribute("aria-describedby")).toBeTruthy();
    const hint = screen.getByRole("status");
    expect(hint.id).toBe(button(angle).getAttribute("aria-describedby"));
    expect(hint.parentElement).toBe(button(angle).parentElement);
    expect(screen.getByRole("heading", { level: 4 }).classList.contains("sr-only")).toBe(true);
    fireEvent.click(button(angle));
    expect(button(angle).getAttribute("aria-pressed")).toBe("false");
    expect(button(angle).getAttribute("aria-describedby")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("heading", { level: 4 }).classList.contains("sr-only")).toBe(false);
    fireEvent.click(button(left));
    expect(button(handAngle).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button(label));
    expect(button(angle).getAttribute("aria-pressed")).toBe("false");
    expect(resolve).toHaveBeenLastCalledWith(h, "headshot", { handView: false, faceView: false, previous: { before: original, after: hand } });
  });

  it.each([
    ["ko", "왼손 크게 보기", "손등 맞춤", /기존 각도로 확대/],
    ["en", "Frame left hand", "Hand angle", /original angle/],
  ] as const)("%s에서 손등 맞춤 설정은 유지하고 실제로 각도를 유지한 경우에만 안내한다", (lang, label, toggle, message) => {
    useI18n.setState({ lang });
    const { h, resolve, applied } = setup();
    resolve.mockReturnValueOnce({ ok: true, original, camera: hand, angleApplied: false })
      .mockReturnValueOnce({ ok: true, original: hand, camera: hand, angleApplied: false })
      .mockReturnValueOnce({ ok: true, original: hand, camera: hand, angleApplied: true });
    function Controls() {
      const detail = useStageActorDetailView(h, false, applied);
      return <StageActorDetailTools detail={detail} locked={false} />;
    }
    render(<Controls />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(screen.getByRole("status").textContent).toMatch(message);
    expect(screen.getByRole("button", { name: label, pressed: true, description: message })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: toggle, pressed: true, description: message }));
    expect(resolve).toHaveBeenLastCalledWith(h, "leftHand", { handView: false, previous: undefined });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: toggle, pressed: false }));
    expect(screen.getByRole("button", { name: toggle, pressed: true })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("표정의 양쪽 사선과 뒷머리를 비교하고 실패한 각도에서는 직전 선택과 복귀 구도를 보존한다", () => {
    useI18n.setState({ lang: "ko" });
    const { h, resolve, current, applied, updateCameraLens } = setup();
    resolve.mockReturnValue({ ok: true, original, camera: face, angleApplied: true });
    function Compare() {
      const detail = useStageActorDetailView(h, false, applied);
      return <>
        <StageActorDetailTools detail={detail} locked={false} />
        <StageReturnToView detail={detail} />
      </>;
    }
    render(<Compare />);
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.queryByRole("combobox")).toBeNull();
    press("얼굴 크게 보기");
    const angle = screen.getByRole("combobox", { name: "인물 기준 보기 각도" });
    expect(screen.getAllByRole("option")).toHaveLength(12);
    press("인물의 왼쪽 30° 보기");
    fireEvent.change(angle, { target: { value: "45" } });
    expect(resolve).toHaveBeenLastCalledWith(h, "headshot", expect.objectContaining({ faceView: true, faceYaw: 45 }));
    expect(screen.getByRole("button", { name: "얼굴 정면" }).getAttribute("aria-pressed")).toBe("false");
    press("반대편 보기 · 오른쪽 45°");
    expect(angle.getAttribute("aria-label")).toBe("인물 기준 보기 각도");
    expect(resolve).toHaveBeenLastCalledWith(h, "headshot", expect.objectContaining({ faceYaw: -45 }));
    resolve.mockReturnValueOnce({ ok: true, original, camera: face, angleApplied: false });
    press("인물의 오른쪽 60° 보기");
    expect(screen.getByRole("status").textContent).toContain("화면이 준비되면");
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("오른쪽 45°");
    expect(updateCameraLens).toHaveBeenCalledTimes(4);
    press("얼굴 정면");
    press("반대편 보기 · 뒷모습");
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("뒷모습");
    press("인물의 오른쪽 135° 보기");
    press("확대 전 구도로 돌아가기");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(current()).toStrictEqual({ ...original, orthographicHeight: undefined });
  });

  it("얼굴과 손을 연달아 확대해도 첫 구도의 렌즈와 이동 상태만 되돌린다", () => {
    const { h, resolve, current, applied, updateCameraLens } = setup();
    resolve.mockReturnValueOnce({ ok: true, original, camera: face })
      .mockReturnValueOnce({ ok: true, original: face, camera: hand });
    const { result } = renderHook(() => useStageActorDetailView(h, false, applied));
    expect(result.current.restore).toBeNull();
    act(() => {
      expect(result.current.focus("headshot")).toBeNull();
      expect(result.current.focus("rightHand")).toBeNull();
    });
    expect(current()).toEqual(hand);
    act(() => { expect(result.current.restore?.()).toBe(true); });
    expect(current()).toStrictEqual({ ...original, orthographicHeight: undefined });
    expect(result.current.restore).toBeNull();
    expect(applied).toHaveBeenCalledTimes(3);
    expect(updateCameraLens).toHaveBeenCalledTimes(3);
  });

  it("정밀 편집을 거쳐도 손등 각도와 맨 처음 구도를 기억하고, 다른 컷을 열면 지운다", () => {
    const { h, resolve, current, applied } = setup();
    resolve.mockReturnValueOnce({ ok: true, original, camera: hand })
      .mockReturnValueOnce({ ok: true, original: hand, camera: face })
      .mockReturnValue({ ok: true, original, camera: hand });
    function Assistant({ memory }: { memory: StageActorDetailMemory }) {
      const detail = useStageActorDetailView(h, false, applied, memory);
      return <>
        <StageActorDetailTools detail={detail} locked={false} />
        <StageReturnToView detail={detail} />
      </>;
    }
    function Editor({ simple, cut = "가" }: { simple: boolean; cut?: string }) {
      const memory = useStageActorDetailMemory(h, cut);
      return simple ? <Assistant memory={memory} /> : null;
    }
    const { rerender } = render(<Editor simple />);
    const focus = () => fireEvent.click(screen.getByRole("button", { name: "오른손 크게 보기" }));
    const back = () => screen.queryByRole("button", { name: "확대 전 구도로 돌아가기" });
    focus();
    rerender(<Editor simple={false} />);
    expect(back()).toBeNull();
    rerender(<Editor simple />);
    expect(back()).toBeTruthy();
    focus();
    expect(resolve).toHaveBeenLastCalledWith(h, "rightHand", {
      handView: true, previous: { before: original, after: hand },
    });
    fireEvent.click(screen.getByRole("button", { name: "확대 전 구도로 돌아가기" }));
    expect(current()).toStrictEqual({ ...original, orthographicHeight: undefined });
    expect(back()).toBeNull();
    focus();
    rerender(<Editor simple={false} cut="나" />);
    rerender(<Editor simple />);
    expect(back()).toBeNull();
    focus();
    expect(resolve).toHaveBeenLastCalledWith(h, "rightHand", { handView: true, previous: undefined });
  });

  it.each<Partial<Host>>([
    { open: false }, { isRestoringScene: true }, { operation: "update" }, { cutWorkId: "work" },
    { cutDocumentKey: "other" }, { sharedStageSessionScopeKey: "other" },
  ])("다른 장면으로 전환하면 확대 직전 위치를 지운다 (%j)", change => {
    const { h, resolve, applied } = setup();
    resolve.mockReturnValue({ ok: true, original, camera: face });
    const { result, rerender } = renderHook((host: Host) => useStageActorDetailView(host, false, applied), { initialProps: h });
    act(() => { result.current.focus("figure"); });
    expect(result.current.restore).not.toBeNull();
    rerender({ ...h, ...change });
    expect(result.current.restore).toBeNull();
    rerender(h);
    expect(result.current.restore).toBeNull();
  });

  it.each<Partial<Host>>([
    { cameraFrameLocked: true }, { frozenCut: true }, { isTransforming: true }, { open: false }, { isRestoringScene: true },
    { operation: "update" }, { cutWorkId: "work" }, { cutDocumentKey: "other" }, { sharedStageSessionScopeKey: "other" },
  ])("같은 호스트가 화면보다 먼저 바뀌면 이전 버튼으로 확대하거나 복귀하지 않는다 (%j)", change => {
    const { h, resolve, applied, updateCameraLens, current } = setup();
    resolve.mockReturnValue({ ok: true, original, camera: face });
    const { result } = renderHook(() => useStageActorDetailView(h, false, applied));
    act(() => { result.current.focus("headshot"); });
    const buttons = result.current;
    Object.assign(h, change);
    act(() => {
      expect(buttons.focus("leftHand")).toBe("unavailable");
      expect(buttons.restore?.()).toBe(false);
    });
    expect(current()).toEqual(face);
    expect(resolve).toHaveBeenCalledOnce();
    expect(updateCameraLens).toHaveBeenCalledOnce();
    expect(applied).toHaveBeenCalledOnce();
  });

  it("동작 중이거나 구도가 잠겼을 때는 정점을 읽지 않고 돌아가기 위치도 보존한다", () => {
    const { h, applied, resolve, updateCameraLens } = setup();
    resolve.mockReturnValue({ ok: true, original, camera: hand });
    const { result, rerender } = renderHook(
      ({ host, busy }) => useStageActorDetailView(host, busy, applied), { initialProps: { host: h, busy: false } },
    );
    act(() => { result.current.focus("leftHand"); });
    for (const host of [{ ...h, cameraFrameLocked: true }, { ...h, isTransforming: true }, { ...h, frozenCut: true }, h]) {
      rerender({ host, busy: host === h });
      expect(result.current.disabled).toBe(true);
      expect(result.current.focus("rightHand")).toBe("unavailable");
      expect(result.current.restore?.()).toBe(false);
    }
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(updateCameraLens).toHaveBeenCalledTimes(1);
    rerender({ host: h, busy: false });
    act(() => { expect(result.current.restore?.()).toBe(true); });
  });

  it("열어 둔 확대 도구에서 인물이 바뀌면 새 선택에 이전 요청을 적용하지 않는다", () => {
    const { h, applied, resolve, updateCameraLens } = setup();
    const { result } = renderHook(() => useStageActorDetailView(h, false, applied));
    const previous = result.current;
    Object.assign(h, { selectedCustomModel: { id: "second", modelId: "other" } });
    act(() => { expect(previous.focus("leftHand")).toBe("selection"); });
    expect(resolve).not.toHaveBeenCalled();
    expect(updateCameraLens).not.toHaveBeenCalled();
    expect(result.current.restore).toBeNull();
  });

  it("로딩과 렌즈 거부를 알리고 실제로 이동한 뒤에만 복귀 버튼을 제공한다", () => {
    const { h, applied, resolve, updateCameraLens, current } = setup();
    resolve.mockReturnValueOnce({ ok: false, reason: "loading" }).mockReturnValue({ ok: true, original, camera: hand });
    function Controls() {
      const detail = useStageActorDetailView(h, false, applied);
      return <>
        <StageActorDetailTools detail={detail} locked={false} />
        <div><button type="button" aria-pressed="false">구도 고정</button><StageReturnToView detail={detail} /></div>
      </>;
    }
    render(<Controls />);
    const frame = screen.getByRole("button", { name: "오른손 크게 보기" });
    const reset = () => screen.queryByRole("button", { name: "확대 전 구도로 돌아가기" });
    fireEvent.click(frame);
    expect(screen.getByRole("status").textContent).toContain("인물과 소품");
    expect(reset()).toBeNull();
    updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(frame);
    expect(screen.getByRole("status").textContent).toContain("화면이 준비되면");
    expect(reset()).toBeNull();
    fireEvent.click(frame);
    expect(resolve).toHaveBeenLastCalledWith(h, "rightHand", { handView: true, previous: undefined });
    expect(current()).toEqual(hand);
    updateCameraLens.mockReturnValueOnce(false);
    fireEvent.click(reset()!);
    expect(reset()?.textContent).toContain("다시 시도");
    fireEvent.click(reset()!);
    expect(current()).toEqual(original);
    expect(reset()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "구도 고정" }));
    expect(applied).toHaveBeenCalledTimes(2);
  });
});
