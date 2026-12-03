// @vitest-environment jsdom
// 체형 비율을 바꾸면 비율 리그가 three-vrm 정규화 휴머노이드를 통째로 새로 만든다
// (`rebuildStudioVrmNormalizedHumanoid`: 새 `Normalized_*` 본, 옛 루트는 장면에서 떨어짐). 포지 헤어는
// 정규화 머리 본에 포털로 붙으므로, 리그 리비전이 바뀐 뒤에는 **새** 머리 본에 붙어 장면에 남아 있어야 한다.
// 회귀: R3F v9 `createPortal` 은 컨테이너가 바뀐 첫 커밋에서 이전 컨테이너(떨어진 옛 머리 본)에 자식을 붙여,
// 헤어가 만들어지고도 화면에서 사라졌다(문서·요약 막대는 헤어를 그대로 가리킴).

import { act, createRoot, extend } from "@react-three/fiber";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";

import { StudioVrmAvatarForge } from "./StudioVrmAvatarForge";
import { createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createStudioVrmAvatarForgeFaceController } from "./studio-vrm-avatar-forge-face-controller";
import { rebuildStudioVrmNormalizedHumanoid } from "./studio-vrm-proportion-vrm-adapter";

import type { VRM } from "@pixiv/three-vrm";

extend(THREE as never);

const noop = () => undefined;

function fakeRenderer(canvas: HTMLCanvasElement): never {
  return {
    domElement: canvas,
    render: noop,
    setSize: noop,
    setPixelRatio: noop,
    setClearAlpha: noop,
    setClearColor: noop,
    getPixelRatio: () => 1,
    getSize: (target: { set: (width: number, height: number) => void }) => target.set(100, 100),
    dispose: noop,
    forceContextLoss: noop,
    compile: noop,
    setAnimationLoop: noop,
    shadowMap: { enabled: false, type: 0 },
    xr: { enabled: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop, isPresenting: false },
    capabilities: {},
    info: { autoReset: true, reset: noop },
    outputColorSpace: "srgb",
    toneMapping: 0,
  } as never;
}

/** 장면(vrm.scene)에 실제로 이어진 포지 그룹들. 떨어진 옛 본 아래의 그룹은 순회에 잡히지 않는다. */
function attachedForgeGroups(vrm: VRM): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  vrm.scene.traverse((object) => {
    if (object.name === "ToonStudioAvatarForge") found.push(object);
  });
  return found;
}

function expectHairMesh(group: THREE.Object3D | undefined): void {
  const hair = group?.getObjectByName("ToonStudioAvatarForgeHair_AuthoredMerged");
  expect(hair).toBeInstanceOf(THREE.Mesh);
  expect((hair as THREE.Mesh).geometry.getAttribute("position").count).toBeGreaterThan(0);
}

const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.unstubAllGlobals();
});

async function mountForge(vrm: VRM) {
  const canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  const root = createRoot(canvas);
  await root.configure({
    gl: fakeRenderer(canvas),
    size: { width: 100, height: 100, top: 0, left: 0 },
    frameloop: "never",
    dpr: 1,
  } as never);
  const faceController = createStudioVrmAvatarForgeFaceController();
  const base = createAvatarForgeState();
  const state = { ...base, hair: { ...base.hair, style: "short" as const } };
  const render = async (rigRevision: number) => {
    await act(async () => {
      root.render(<StudioVrmAvatarForge vrm={vrm} state={state} rigRevision={rigRevision} faceController={faceController} />);
    });
  };
  cleanups.push(() => {
    root.unmount();
    canvas.remove();
  });
  return { render };
}

describe("StudioVrmAvatarForge after the proportion rig rebuilds the normalized humanoid", () => {
  it("re-attaches the procedural hair to the new normalized head instead of the detached old one", async () => {
    const vrm = createAuthoringPoseVrm();
    const view = await mountForge(vrm);
    await view.render(0);

    const firstHead = vrm.humanoid.getNormalizedBoneNode("head");
    const [first] = attachedForgeGroups(vrm);
    expect(first?.parent).toBe(firstHead);
    expectHairMesh(first);

    // 비율 리그가 관절을 옮긴 뒤 하는 일과 같다: 새 정규화 리그로 바꾸고 리그 리비전을 올린다.
    expect(rebuildStudioVrmNormalizedHumanoid(vrm)).toBe(true);
    const nextHead = vrm.humanoid.getNormalizedBoneNode("head");
    expect(nextHead).not.toBe(firstHead);
    await view.render(1);

    const attached = attachedForgeGroups(vrm);
    expect(attached).toHaveLength(1);
    expect(attached[0]?.parent).toBe(nextHead);
    expectHairMesh(attached[0]);
    expect(firstHead?.children.some((child) => child.name === "ToonStudioAvatarForge")).toBe(false);

    // 두 번째 변경에서도(리비전이 계속 오를 때) 같은 규칙이 지켜진다.
    expect(rebuildStudioVrmNormalizedHumanoid(vrm)).toBe(true);
    const thirdHead = vrm.humanoid.getNormalizedBoneNode("head");
    await view.render(2);
    expect(attachedForgeGroups(vrm).map((group) => group.parent)).toEqual([thirdHead]);
  });
});
