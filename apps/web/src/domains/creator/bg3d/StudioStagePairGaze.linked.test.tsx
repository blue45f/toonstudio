// @vitest-environment jsdom
import { createRoot, extend } from "@react-three/fiber";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Group, MathUtils, Quaternion, Scene, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { BgCustomModelMesh } from "./StudioBg3dCustomModelMesh";
import { StudioStagePairGaze } from "./StudioStagePairGaze";
import { normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { planStageGuestGaze } from "./studio-stage-guest-gaze";
import type { StagePairGazeCommand } from "./studio-stage-pair-gaze";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { useStageDialoguePair } from "./useStageDialoguePair";

afterEach(cleanup);

function Controls({ h }: { h: Parameters<typeof StudioStagePairGaze>[0]["h"] }) {
  const pair = useStageDialoguePair(h);
  return <StudioStagePairGaze h={h} pair={pair} disabled={false} />;
}

function fixture() {
  const [lead] = createStudioShared3dSceneSession([
    { elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument() },
  ]).characters;
  const jihoo = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-academy-male");
  if (!jihoo) throw new Error("학원물 배역이 필요합니다.");
  const guest = { id: "guest", name: "지후 (교복)", modelId: jihoo.id };
  const h = {
    effectiveSelectedSharedCharacterElementId: lead.elementId, customModels: [guest], readyCloneIds: new Set([guest.id]),
    modelLibrary: [{ id: guest.modelId, contentHash: "sha256:" + jihoo.sha256 }], sharedCharacters: [lead],
    sharedCharacterStatuses: { [lead.runtimeKey]: "ready" as const }, sharedCharacterCaptureElementIds: [lead.elementId],
    commitStagePairGaze: vi.fn<StagePairGazeCommand>(() => "applied"),
  };
  return { h, guest, lead };
}

const button = () => screen.getByRole("button", { name: "지후가 루미 보기" });

describe("객원 한 명이 선택한 원고 인물 보기", () => {
  it("원고 인물을 선택한 상태에서 객원과 원고 출처를 구분하고 조작 단서·결과를 읽을 수 있다", () => {
    const { h, lead, guest } = fixture();
    const { elementId, sourceHash, placementHash } = lead;
    const view = render(<Controls h={h} />);
    const control = button();
    control.focus();
    expect(document.activeElement).toBe(control);
    expect(control.tabIndex).toBe(0);
    expect(control.className).toContain("focus-visible:");
    expect(control.className).toContain("min-h-11");
    expect(control.className).toContain("min-w-11");
    expect(control.getAttribute("aria-describedby")).toBe(screen.getByRole("status").id);
    expect(screen.getByRole("status").textContent).toContain("고개만");
    fireEvent.click(control);
    expect(h.commitStagePairGaze).toHaveBeenCalledExactlyOnceWith({
      mode: "linked", actors: [{ id: guest.id, modelId: guest.modelId, contentHash: h.modelLibrary[0].contentHash }],
      target: { elementId, sourceHash, placementHash },
    });
    expect(h.effectiveSelectedSharedCharacterElementId).toBe(elementId);
    expect(screen.getByRole("status").textContent).toContain("고개만 돌렸어요");
    view.rerender(<Controls h={{ ...h, sharedCharacters: [{ ...lead, placementHash: "sha256:moved" }] }} />);
    expect(screen.getByRole("status").textContent).not.toContain("돌렸어요");
    for (const [outcome, hint] of [["turn", "몸을"], ["distance", "떨어뜨려"], ["pose", "강도"], ["unchanged", "이미"]] as const) {
      h.commitStagePairGaze.mockReturnValue(outcome);
      fireEvent.click(button());
      expect(screen.getByRole("status").textContent).toContain(hint);
    }
  });

  it("다른 인물로 대체하지 않고 명시적 잠금·준비·촬영 제외 상태를 안내한다", () => {
    const { h, lead, guest } = fixture();
    const view = render(<Controls h={h} />);
    for (const patch of [
      { sharedCharacterStatuses: { [lead.runtimeKey]: "loading" as const } }, { sharedCharacterCaptureElementIds: [] },
      { sharedCharacters: [{ ...lead, locked: true }] }, { readyCloneIds: new Set<string>() },
      { customModels: [{ ...guest, locked: true }] }, { frozenCut: true },
    ]) {
      view.rerender(<Controls h={{ ...h, ...patch }} />);
      expect(button()).toHaveProperty("disabled", true);
      fireEvent.click(button());
    }
    expect(h.commitStagePairGaze).not.toHaveBeenCalled();
    view.rerender(<Controls h={h} />);
    h.sharedCharacters[0] = { ...lead, sourceHash: "sha256:changed" };
    fireEvent.click(button());
    expect(h.commitStagePairGaze).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("연결 상태");
  });

  it("받침과 언어에 따라 동작 주체를 구분한다", () => {
    const { h, guest, lead } = fixture();
    const { lang, setLang } = useI18n.getState();
    const view = render(<Controls h={{ ...h, customModels: [{ ...guest, name: "가을" }] }} />);
    expect(screen.getByRole("button", { name: "가을이 루미 보기" })).toBeTruthy();
    try {
      act(() => setLang("en"));
      view.rerender(<Controls h={{ ...h, customModels: [{ ...guest, name: "Jihoo" }], sharedCharacters: [{ ...lead, label: "Lumi" }] }} />);
      expect(screen.getByRole("button", { name: "Have Jihoo look at Lumi" })).toBeTruthy();
    } finally {
      act(() => setLang(lang));
    }
  });
});

extend({ Group });

it("실제 지후 복제본이 기울인 골반과 몸통을 유지한 채 다른 키의 상대를 보고 다시 돌아온다", async () => {
  const guest = await dialogueActor("academy-male", 0);
  const stance = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "contrapposto-idle");
  if (!stance) throw new Error("기울인 서기 자세가 없습니다.");
  const joints = buildStagePoseJointOverrides(guest.joints, stance)
    .map(item => ({ jointKey: item.jointKey, rotationOffset: item.rotation }));
  const pose = normalizeStudioBg3dPoseLayer({ enabled: true, weight: 0.81, joints });
  if (!pose) throw new Error("서기 자세를 읽을 수 없습니다.");
  guest.model.pose = pose;
  guest.model.rotation[1] = MathUtils.degToRad(52);
  const target = new Vector3(0.4, 1.24, 0.1);
  const turned = planStageGuestGaze(guest, target.toArray());
  if (typeof turned === "string") throw new Error(turned);
  const canvas = document.createElement("canvas"), scene = new Scene();
  const root = createRoot(canvas), noop = () => undefined;
  const gl = {
    domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, dispose: noop, forceContextLoss: noop,
    xr: { addEventListener: noop, removeEventListener: noop, isPresenting: false },
  };
  await root.configure({ gl, scene, size: { width: 375, height: 420, top: 0, left: 0 }, frameloop: "never", dpr: 1 });
  const status = vi.fn();
  const show = async (instance: BgCustomModelInstance) => {
    await act(async () => {
      root.render(<BgCustomModelMesh instance={instance} cachedRoot={guest.root} animations={[]} selected={false}
        capturing={false} targetFps={30} lodBias={1} onSelect={noop} onSurfacePick={() => false}
        registerRef={noop} registerAnimationTime={noop} registerRigBake={noop} onAnimationComplete={noop} onCloneStatus={status} />);
    });
    await waitFor(() => expect(status).toHaveBeenLastCalledWith([instance.id], "ready"));
    const bone = (name: string) => {
      const node = scene.getObjectByName(name);
      if (!node) throw new Error(name);
      return node;
    };
    scene.updateMatrixWorld(true);
    const eyes = bone("TS_EyeL").getWorldPosition(new Vector3()).lerp(bone("TS_EyeR").getWorldPosition(new Vector3()), 0.5);
    const head = bone("mixamorigHead");
    const forward = new Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new Quaternion()));
    const body = ["Hips", "Spine", "LeftArm", "LeftHand", "RightArm", "RightHand", "RightFoot"]
      .map(name => bone("mixamorig" + name).matrixWorld.toArray());
    return { uuid: head.uuid, angle: MathUtils.radToDeg(forward.angleTo(target.clone().sub(eyes))), body };
  };
  try {
    const initial = await show(guest.model);
    const result = await show(turned);
    expect(initial.angle).toBeGreaterThan(15);
    expect(result.angle).toBeLessThan(0.1);
    expect(result.uuid).toBe(initial.uuid);
    expect(result.body).toEqual(initial.body);
    expect(await show(guest.model)).toEqual(initial);
    expect(await show(turned)).toEqual(result);
  } finally {
    await act(async () => root.unmount());
  }
});
