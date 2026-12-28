import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { MathUtils, PerspectiveCamera, Quaternion, Scene, Vector3 } from "three";
import { afterEach, expect, vi } from "vitest";

import { useCharacterShaperBinding } from "../character-platform/sculpt-workspace/useCharacterSculptBinding";
import { useCharacterAuthoringInputs } from "../character-platform/ui/use-character-authoring-inputs";
import { useCharacterPlatformWorkbench } from "../character-platform/ui/use-character-platform-workbench";
import { STUDIO_HUMANOID_BONE_NAMES, type StudioHumanoidBoneName } from "./humanoid-bones";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { holdStudioVrmFingerRotations } from "./studio-vrm-rendered-fingers";
import { applyRotationToVrm } from "./StudioVrmViewportUtils";
import { useStudioVrmPoserController } from "./useStudioVrmPoserController";

import type { VRM } from "@pixiv/three-vrm";
import type { StudioVrmPhotoPoseApplyPayload } from "./StudioVrmPhotoPoseScanner";
import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
const library = vi.hoisted((): { character: VRM | null } => ({ character: null }));
// 창을 열면 앱이 스스로 기본 캐릭터를 부른다. 그 요청에 시험용 캐릭터를 돌려주어 화면과 같은 길로 설치한다.
vi.mock("./studio-vrm-asset-runtime", async (importOriginal) => ({
  ...await importOriginal<object>(), loadStudioVrmAsset: async () => library.character,
}));
vi.mock("../workspace/local-database-runtime", async (importOriginal) => ({
  ...await importOriginal<object>(),
  acquireStudioLocalDatabase: async () => ({
    kvGet: async (namespace: string, key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
    kvSet: async (namespace: string, key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
    asAsyncKeyValueStore: (namespace: string) => ({
      get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
      set: async (key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
      delete: async (key: string) => { database.rows.delete(`${namespace}/${key}`); },
    }),
  }),
}));

afterEach(() => { cleanup(); database.rows.clear(); });

/** 팔이 넉넉히 닿으면서 위팔이 두 축으로 함께 도는 자리(m). */
export const HAND_TARGET = [0.15, 1.1, 0.35] as const;
/** 눈으로 구분할 수 없는 차이. 고치기 전에는 손을 놓고 0.4초 만에 20° 넘게 어긋났다. */
const SAME_POSE_DEGREES = 0.05;

export type ShownPose = Readonly<Partial<Record<StudioHumanoidBoneName, Quaternion>>>;

interface StudioView {
  readonly h: StudioVrmPoserHost;
  readonly documentReady: boolean;
  readonly workbench?: ReturnType<typeof useCharacterPlatformWorkbench>;
  /** 원고 없이 연 창에는 없다. */
  readonly authoring: ReturnType<typeof useCharacterPlatformWorkbench>["authoring"] | null;
}

/** 화면의 Actor가 하는 일만 대신한다. 포즈 상태가 바뀌면 모델에 다시 입히고, 몸 방향이 바뀌면 모델을 돌린다. */
function useActorStandIn(h: StudioVrmPoserHost) {
  const { vrm, customBones, customYOffset, poseTranslations, effectiveFingerEdits, bodyScale, bodyRotation } = h;
  const { proportionRigRevision, webcamActive, lockedPoseBones, documentLockedBonesRef } = h;
  const previousHands = useRef<ReturnType<typeof holdStudioVrmFingerRotations>>(null);
  useEffect(() => {
    if (!vrm) return;
    applyPoserVisualState(vrm, { bones: customBones, yOffset: customYOffset, poseTranslations, fingerEdits: effectiveFingerEdits, bodyScale });
    previousHands.current = holdStudioVrmFingerRotations(vrm, previousHands.current, effectiveFingerEdits, {
      rigRevision: proportionRigRevision, webcamActive, locked: lockedPoseBones, fixed: documentLockedBonesRef.current,
    });
  }, [vrm, customBones, customYOffset, poseTranslations, effectiveFingerEdits, bodyScale,
    proportionRigRevision, webcamActive, lockedPoseBones, documentLockedBonesRef]);
  useEffect(() => { if (vrm) applyRotationToVrm(vrm, bodyRotation); }, [vrm, bodyRotation]);
}

const wait = (milliseconds: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, milliseconds)); });

export async function openStudio({ withDocument, model = "sample.vrm" }: { withDocument: boolean | "cards"; model?: string }) {
  const vrm = await loadBundledCharacter(model);
  library.character = vrm;
  const scene = new Scene();
  scene.add(vrm.scene);
  const callbacks = { open: true, onClose: vi.fn(), onInsert: vi.fn() };
  function useCardWorkspace(): StudioView {
    const host = useStudioVrmPoserController(callbacks);
    const binding = useCharacterShaperBinding(host, { runtimeOnly: true });
    const workbench = useCharacterPlatformWorkbench(host, binding, { documentAuthority: true });
    const h = useCharacterAuthoringInputs(host, workbench.authoring, true);
    useActorStandIn(h);
    return { h, workbench, documentReady: workbench.authoring.hydrated && workbench.poseRuntime.ready, authoring: workbench.authoring };
  }
  function useWorkspace(): StudioView {
    const h = useStudioVrmPoserController(callbacks);
    useActorStandIn(h);
    const binding = useCharacterShaperBinding(h, { runtimeOnly: true });
    const workbench = useCharacterPlatformWorkbench(h, binding, { documentAuthority: true, legacyEditing: true });
    return { h, documentReady: workbench.authoring.hydrated, authoring: workbench.authoring };
  }
  function useDialog(): StudioView {
    const h = useStudioVrmPoserController(callbacks);
    useActorStandIn(h);
    return { h, documentReady: true, authoring: null };
  }
  const hook = renderHook(withDocument === "cards" ? useCardWorkspace : withDocument ? useWorkspace : useDialog);
  const h = () => hook.result.current.h;
  /** 0.5초 동안 상태가 바뀌지 않을 때까지 기다린다. 고정점 보정과 문서 동기화, 0.45초 뒤의 자동 기록까지 끝난 때다. */
  const settle = async () => {
    const deadline = performance.now() + 8_000;
    for (let quiet = 0, last = hook.result.current; quiet < 5;) {
      if (performance.now() > deadline) throw new Error("8초가 지나도 자세가 멈추지 않았습니다. 고정점 보정과 문서 동기화가 서로를 다시 부릅니다.");
      await wait(100);
      quiet = hook.result.current === last ? quiet + 1 : 0;
      last = hook.result.current;
    }
  };
  await waitFor(() => expect(h().status).toBe("ready"), { timeout: 10_000 });
  h().captureRef.current.scene = scene;
  h().captureRef.current.camera = new PerspectiveCamera();
  // 창을 열 때 앱이 맞추는 기본값이다. 이 상태에서는 고른 팔만 움직인다.
  act(() => { h().setFullBodyIkEnabled(false); h().setFootPlantEnabled(false); });
  await waitFor(() => expect(hook.result.current.documentReady).toBe(true), { timeout: 5_000 });
  await settle();
  const shown = (): ShownPose => Object.fromEntries(STUDIO_HUMANOID_BONE_NAMES.flatMap((name) => {
    const node = vrm.humanoid.getNormalizedBoneNode(name);
    return node ? [[name, node.quaternion.clone()]] : [];
  }));
  const history = () => ({
    entries: h().fullStateHistoryRef.current.entries.length, index: h().fullStateHistoryRef.current.index,
    canUndo: h().canUndo, canRedo: h().canRedo,
  });
  const leftHand = () => {
    const hand = vrm.humanoid.getNormalizedBoneNode("leftHand");
    if (!hand) throw new Error("왼손 관절이 없습니다.");
    return hand.getWorldPosition(new Vector3());
  };
  let pin = new Vector3(...HAND_TARGET);
  /** 왼손을 끌어 고정한다. 놓기 직전에 보인 자세를 돌려준다. */
  const moveLeftHand = (target: readonly [number, number, number] = HAND_TARGET) => {
    act(() => { expect(h().previewJointHandleIk("leftHand", target)).not.toBeNull(); });
    const preview = shown();
    act(() => { h().handleJointHandleIkCommit("leftHand", target); });
    pin = leftHand();
    if (target === HAND_TARGET) expect(pin.distanceTo(new Vector3(...target))).toBeLessThan(0.001);
    return preview;
  };
  const undo = async () => { act(() => { h().doUndo(); }); await settle(); };
  const redo = async () => { act(() => { h().doRedo(); }); await settle(); };
  /** 왼손이 고정한 자리에서 떨어진 거리(m). */
  const fromPin = () => leftHand().distanceTo(pin);
  return { h, authoring: () => hook.result.current.authoring, workbench: () => hook.result.current.workbench,
    vrm, shown, history, settle, moveLeftHand, fromPin, undo, redo };
}
export type Studio = Awaited<ReturnType<typeof openStudio>>;

export type Angles = Readonly<Record<string, readonly [number, number, number]>>;
/** 사진에서 읽은 관절 각도(XYZ 라디안)를 적용 창이 넘기는 모양으로 만든다. */
export const photoOf = (bones: Angles): StudioVrmPhotoPoseApplyPayload => ({
  sourceName: "pose.png", bones, landmarks: [], worldLandmarks: [], fingerEdits: {}, detectedHandSides: [],
  confidence: {
    overall: 1, coverage: 1, quality: "high", lowConfidenceGroups: [],
    groups: { torso: 1, leftArm: 1, rightArm: 1, leftLeg: 1, rightLeg: 1 },
    joints: { leftShoulder: 1, rightShoulder: 1, leftElbow: 1, rightElbow: 1, leftWrist: 1, rightWrist: 1,
      leftHip: 1, rightHip: 1, leftKnee: 1, rightKnee: 1, leftAnkle: 1, rightAnkle: 1 },
  },
});

/** 두 자세에서 눈에 띄게 다른 관절과 그 각도(°). */
export function differences(left: ShownPose, right: ShownPose, only?: (name: string) => boolean) {
  return Object.fromEntries(STUDIO_HUMANOID_BONE_NAMES.flatMap((name) => {
    const a = left[name]; const b = right[name];
    if (!a || !b || (only && !only(name))) return [];
    const degrees = MathUtils.radToDeg(a.angleTo(b));
    return degrees > SAME_POSE_DEGREES ? [[name, Number(degrees.toFixed(2))]] : [];
  }));
}
