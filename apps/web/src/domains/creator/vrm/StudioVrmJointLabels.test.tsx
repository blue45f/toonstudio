// @vitest-environment jsdom

import { readFileSync } from "node:fs";

import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRestingHand } from "./studio-vrm-hand-poses";
import { STUDIO_VRM_JOINT_HANDLE_DEFINITIONS } from "./studio-vrm-joint-handle-definitions";
import { studioVrmJointName, studioVrmJointNameKey, useStudioVrmJointHandleText } from "./studio-vrm-joint-i18n";
import { jointStatusText, type StudioVrmJointStatusId } from "./studio-vrm-joint-status-i18n";
import { BONE_CATEGORIES, BONE_LABELS } from "./studio-vrm-poser-catalogs";
import { StudioVrmJointFineTuneSection } from "./StudioVrmJointFineTuneSection";
import { StudioVrmJointHandleCard } from "./StudioVrmJointHandleCard";
import { StudioVrmRigAssistPanel } from "./StudioVrmRigAssistPanel";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

import {
  getI18nRuntimeTranslationSources, i18nDict, registerI18nLocaleEntries, triggerTranslationBundleUpdate, useI18n,
} from "@/shared/lib/i18n";

const SOURCES = ["StudioVrmJointFineTuneSection", "StudioVrmJointHandleCard", "StudioVrmRigAssistPanel"];
const HANGUL = /[가-힣]/u;
const originalLang = useI18n.getState().lang;
const setLang = (lang: string) => act(() => useI18n.setState({ lang }));
const visibleTexts = (root: HTMLElement) => [
  root.textContent ?? "",
  ...[...root.querySelectorAll("[title], [aria-label]")]
    .flatMap((node) => [node.getAttribute("title") ?? "", node.getAttribute("aria-label") ?? ""]),
].join("\n");

const setJointHandleStatus = vi.fn();
const host = (changes: Record<string, unknown> = {}) => ({
  vrm: {}, activePoseId: "default", activeCategory: "head", customBones: {}, customYOffset: 0, fingerEdits: {},
  jointLimitsEnabled: true, lockedPoseBones: ["neck"], showPoseBoneOverlay: true, viewportHandIkEnabled: false,
  selectedViewportPoseBone: null, selectedJointHandle: null, savedPoses: [], isCapturing: false, idleAnimation: false,
  webcamActive: true, persistentIkReconciling: false, jointHandleStatus: "", manualPoseDetailsRef: createRef(),
  hideOnTab: () => false, jointHandlesVisible: true, ikHandleDragMode: "screen", ikHandleAxisLock: "free",
  jointHandleInteracting: false, setJointHandleStatus, cancelJointIkTransaction: vi.fn(), setIkHandleDragMode: vi.fn(),
  setIkHandleAxisLock: vi.fn(), setJointHandlesVisible: vi.fn(), ...changes,
}) as unknown as StudioVrmPoserHost;
const pins = (["leftHand", "rightHand", "leftFoot", "rightFoot"] as const).map((effector) => ({
  effector, enabled: true, locked: true, target: [0, 0, 0], pole: [0, 0, 0],
}));
function Joints({ category = "head", constraints = pins }: { readonly category?: string; readonly constraints?: readonly unknown[] }) {
  return (
    <>
      <StudioVrmJointHandleCard h={host()} />
      <StudioVrmRigAssistPanel
        disabled={false} jointProfile="neutral" fullBodyIk footPlant={false} floorHeight={0} rootYOffset={0}
        translations={{ version: 1, root: [0, 0, 0], hips: [0, 0, 0], spine: [0, 0, 0] }}
        ikConstraints={constraints as never}
        onJointProfileChange={vi.fn()} onFullBodyIkChange={vi.fn()} onFootPlantChange={vi.fn()} onFloorHeightChange={vi.fn()}
        onResetTranslations={vi.fn()} onConstraintEnabledChange={vi.fn()} onConstraintLockedChange={vi.fn()} onConstraintRemove={vi.fn()}
      />
      {/* 이름은 캐릭터가 없어도 보인다. 손가락 각도를 재는 실제 뼈대는 이 시험에 필요 없다. */}
      <StudioVrmJointFineTuneSection h={host({ activeCategory: category, vrm: null })} />
    </>
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setJointHandleStatus.mockClear();
  setLang("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setLang(originalLang);
});

it("관절 미세 조정에서 원고가 고정한 마디는 해제 후에만 초기화할 수 있다", () => {
  const resetEditableFingers = vi.fn();
  const h = host({
    activeCategory: "leftFingers", webcamActive: false, fingerEdits: createRestingHand("left"),
    documentLockedBonesRef: { current: ["leftIndexProximal"] }, resetEditableFingers,
  });
  const { container, rerender } = render(<StudioVrmJointFineTuneSection h={h} />);
  const row = container.querySelector<HTMLElement>('[data-vrm-pose-bone="leftIndexProximal"]');
  if (!row) throw new Error("왼 검지 조절이 보이지 않아요.");
  const reset = within(row).getByText("초기화");
  expect(row.querySelectorAll("input:disabled")).toHaveLength(3);
  expect(reset.hasAttribute("disabled")).toBe(true);
  fireEvent.click(reset);
  expect(resetEditableFingers).not.toHaveBeenCalled();
  h.documentLockedBonesRef.current = [];
  rerender(<StudioVrmJointFineTuneSection h={h} />);
  fireEvent.click(reset);
  expect(resetEditableFingers).toHaveBeenCalledExactlyOnceWith("leftIndexProximal");
});

describe("관절 구역의 언어", () => {
  it("한국어 이름과 단추는 그대로다", () => {
    render(<Joints />);
    expect(screen.getByRole("button", { name: "머리 (Head)" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "목 (Neck) 뒤틀기 회전" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "발 접지·균형 맞춤" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "왼손 고정점 사용" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "깊이" }));
    expect(setJointHandleStatus).toHaveBeenLastCalledWith("깊이 이동 · 위로 끌면 멀리, 아래로 끌면 가까이 이동해요.");
  });

  // 번역이 아직 없는 언어(프랑스어)는 한국어가 아니라 영어로 떨어진다.
  it.each(["en", "fr"])("%s 화면에는 관절 이름·슬라이더·단추·안내에 한글이 남지 않는다", (lang) => {
    setLang(lang);
    const { container, rerender } = render(<Joints constraints={[]} />);
    expect(visibleTexts(container)).not.toMatch(HANGUL);
    for (const { id, bones } of BONE_CATEGORIES) {
      rerender(<Joints category={id} />);
      expect(container.querySelectorAll("[data-vrm-pose-bone]")).toHaveLength(bones.length);
      expect(visibleTexts(container), id).not.toMatch(HANGUL);
    }
    fireEvent.click(screen.getByRole("button", { name: "Depth" }));
    fireEvent.click(screen.getByRole("button", { name: "X" }));
    for (const [message] of setJointHandleStatus.mock.calls) expect(message).not.toMatch(HANGUL);
    expect(setJointHandleStatus).toHaveBeenLastCalledWith(expect.stringMatching(/Current mode: X axis only\.$/u));
  });

  it("언어를 바꾸면 이미 뜬 구역도 바뀌고, 늦게 도착한 번역이 닿는다", () => {
    render(<Joints />);
    setLang("ja");
    expect(screen.getByRole("button", { name: "Head" })).toBeTruthy();
    act(() => {
      registerI18nLocaleEntries("ja", { [studioVrmJointNameKey("head")]: "頭" });
      triggerTranslationBundleUpdate();
    });
    expect(screen.getByRole("button", { name: "頭" })).toBeTruthy();
    // React Compiler가 문구를 `t`에 묶어 기억하면 실제 빌드에서는 위의 갱신이 화면에 닿지 않는다.
    for (const file of SOURCES) {
      expect(readFileSync(`apps/web/src/domains/creator/vrm/${file}.tsx`, "utf8"), file).toMatch(/^"use no memo";/u);
    }
  });
});

describe("3D 관절 핸들의 언어", () => {
  const hips = STUDIO_VRM_JOINT_HANDLE_DEFINITIONS.find(({ bone }) => bone === "hips")!;
  const wrist = STUDIO_VRM_JOINT_HANDLE_DEFINITIONS.find(({ bone }) => bone === "leftHand")!;

  it("한국어는 읽어 주는 이름과 도움말이 그대로다", () => {
    const text = renderHook(() => useStudioVrmJointHandleText()).result.current;
    expect(text.rotation(hips, { locked: false, limit: "near", axisLock: "x" })).toEqual({
      label: "골반 관절 미세 조정 · 해부학 한계에 가까워요",
      title: "골반: 끌어서 미세 조정 · Shift 정밀 조정 · 로컬 X축 · 우클릭 또는 길게 눌러 잠금 · 해부학 한계에 가까워요",
      tag: "골반 · 미세 조정 · 해부학 한계에 가까워요",
    });
    expect(text.rotation(hips, { locked: true, limit: undefined, axisLock: "free" })).toEqual({
      label: "골반 관절 잠금됨", title: "골반: 잠김 · 우클릭 또는 길게 눌러 잠금 해제", tag: "골반 · 잠금",
    });
    expect(text.ik(wrist, { pole: false, locked: false, dragMode: "screen", axisLock: "free" })).toEqual({
      label: "왼손목 관절 IK 목표 이동", title: "왼손목 목표: 화면 평면 이동 · 자유 축 · 우클릭 또는 길게 눌러 잠금",
    });
    expect(text.ik(wrist, { pole: true, locked: true, dragMode: "depth", axisLock: "z" })).toEqual({
      label: "왼손목 IK 폴 방향 이동 잠금됨", title: "왼손목: 잠김 · 우클릭 또는 길게 눌러 잠금 해제",
    });
  });

  it("영어는 관절마다 다른 짧은 이름을 쓰고 한글이 남지 않는다", () => {
    setLang("en");
    const text = renderHook(() => useStudioVrmJointHandleText()).result.current;
    const tags = STUDIO_VRM_JOINT_HANDLE_DEFINITIONS.map((joint) => {
      const spoken = [false, true].flatMap((locked) => [
        ...Object.values(text.rotation(joint, { locked, limit: "at", axisLock: "y" })),
        ...Object.values(text.ik(joint, { pole: locked, locked, dragMode: "depth", axisLock: "y" })),
      ]).join("\n");
      expect(spoken).not.toMatch(/[가-힣{}]/u);
      return text.rotation(joint, { locked: false, limit: undefined, axisLock: "free" }).tag;
    });
    // 화면 위 좁은 이름표라 괄호 속 리그 이름은 넣지 않는다.
    expect(tags.join("")).not.toContain("(");
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags).toContain("Left elbow · Fine-tune");
  });

  it("같은 문구를 다시 만들지 않고, 번역 묶음이 바뀌면 새로 만든다", () => {
    setLang("en");
    const { result, rerender } = renderHook(() => useStudioVrmJointHandleText());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    act(() => triggerTranslationBundleUpdate());
    expect(result.current).not.toBe(first);
  });
});

describe("관절 상태 문구의 언어", () => {
  it("관절 이름을 고른 언어로 넣는다", () => {
    expect(jointStatusText("rotated", { joint: studioVrmJointName("leftLowerArm") }))
      .toBe("왼쪽 팔꿈치 (L Lower Arm) 회전 적용 완료 · 실행 취소로 한 번에 되돌릴 수 있어요.");
    setLang("en");
    expect(jointStatusText("rotated", { joint: studioVrmJointName("leftLowerArm") }))
      .toBe("Left elbow (L Lower Arm): rotation applied · You can undo it in one step.");
    expect(studioVrmJointName("leftIndexProximal")).toBe("Left index proximal");
    expect(studioVrmJointName("unknownBone")).toBe("unknownBone");
  });

  it("모든 문구와 관절 이름이 두 언어에 있고 영어가 나머지 언어의 번역 원문으로 올라간다", () => {
    const keysOf = (locale: "ko" | "en") => Object.keys(i18nDict[locale] ?? {})
      .filter((key) => /^studio\.(?:vrmJoint|vrmJointStatus|vrmRigAssist)\./u.test(key)).sort();
    const keys = keysOf("ko");
    expect(keysOf("en")).toEqual(keys);
    for (const bone of Object.keys(BONE_LABELS)) expect(keys).toContain(studioVrmJointNameKey(bone));
    const sources = new Map(getI18nRuntimeTranslationSources().map(({ key, locale }) => [key, locale]));
    const placeholders = (text: string | undefined) => text?.match(/\{\w+\}/gu)?.sort() ?? [];
    for (const key of keys) {
      expect(sources.get(key), key).toBe("en");
      expect(i18nDict.en?.[key], key).not.toMatch(HANGUL);
      expect(placeholders(i18nDict.en?.[key]), key).toEqual(placeholders(i18nDict.ko?.[key]));
    }
    const names = Object.keys(BONE_LABELS).map((bone) => i18nDict.en?.[studioVrmJointNameKey(bone)]);
    expect(new Set(names).size).toBe(names.length);
    expect(jointStatusText("pinsRealigned" satisfies StudioVrmJointStatusId, { count: 2 })).toBe("고정점 2개를 현재 포즈에 다시 맞췄어요.");
  });
});
