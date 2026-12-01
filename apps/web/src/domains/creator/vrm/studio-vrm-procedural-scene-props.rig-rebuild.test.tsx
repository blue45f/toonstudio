// @vitest-environment jsdom
// 체형 비율을 바꾸면 비율 리그가 three-vrm 정규화 휴머노이드를 통째로 새로 만든다
// (`rebuildStudioVrmNormalizedHumanoid`: 새 `Normalized_*` 본, 옛 루트는 장면에서 떨어짐). 본에 붙인 주변 장면
// 오브젝트(`SceneProp3D`)는 리그 리비전이 바뀐 뒤 **새** 본에 붙어 장면에 남아 있어야 한다.
// 회귀: 붙일 본을 `[vrm, attachmentBone]` 에만 묶인 상태로 들고 있어, 리그를 다시 만든 뒤에도 떨어진 옛 본에
// 남아 소품이 화면에서 사라졌다(소품 목록과 장착 설정은 그대로).

import { act, createRoot, extend } from "@react-three/fiber";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";

import { SceneProp3D } from "./studio-vrm-procedural-scene-props";
import { rebuildStudioVrmNormalizedHumanoid } from "./studio-vrm-proportion-vrm-adapter";

import type { ScenePropAttachmentConfig } from "./studio-vrm-scene-props";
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

/** 본 아래의 소품 그룹: 메시를 가진 자식(정규화 손가락 노드처럼 메시가 없는 자식은 뺀다). */
function propChildren(node: THREE.Object3D | null): THREE.Object3D[] {
  if (!node) return [];
  return node.children.filter((child) => {
    let meshes = 0;
    child.traverse((object) => { if ((object as THREE.Mesh).isMesh) meshes += 1; });
    return meshes > 0;
  });
}

/** 장면(vrm.scene)에 실제로 이어진 오른손 정규화 본 아래의 소품 그룹. */
function attachedProps(vrm: VRM): THREE.Object3D[] {
  const hand = vrm.humanoid.getNormalizedBoneNode("rightHand");
  let root: THREE.Object3D | null = hand;
  while (root?.parent) root = root.parent;
  return hand && root === vrm.scene ? propChildren(hand) : [];
}

const RIGHT_HAND: ScenePropAttachmentConfig = {
  bone: "rightHand", offsetX: 0.02, offsetY: 0.02, offsetZ: 0, rotX: 0, rotY: 0, rotZ: 0, scale: 0.4,
};

const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.unstubAllGlobals();
});

async function mountProp(vrm: VRM) {
  const canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  const root = createRoot(canvas);
  await root.configure({
    gl: fakeRenderer(canvas),
    size: { width: 100, height: 100, top: 0, left: 0 },
    frameloop: "never",
    dpr: 1,
  } as never);
  const render = async (rigRevision: number, config: ScenePropAttachmentConfig = RIGHT_HAND) => {
    await act(async () => {
      root.render(
        <SceneProp3D propId="ring" vrm={vrm} config={config} defaultPosition={[0, 0, 0]} defaultScale={1} rigRevision={rigRevision} />,
      );
    });
  };
  cleanups.push(() => {
    root.unmount();
    canvas.remove();
  });
  return { render };
}

describe("SceneProp3D after the proportion rig rebuilds the normalized humanoid", () => {
  it("re-attaches a bone-attached scene prop to the new normalized bone instead of the detached old one", async () => {
    const vrm = createAuthoringPoseVrm();
    const view = await mountProp(vrm);
    await view.render(0);

    const firstHand = vrm.humanoid.getNormalizedBoneNode("rightHand");
    const [first] = attachedProps(vrm);
    expect(first?.parent).toBe(firstHand);

    // 비율 리그가 관절을 옮긴 뒤 하는 일과 같다: 새 정규화 리그로 바꾸고 리그 리비전을 올린다.
    expect(rebuildStudioVrmNormalizedHumanoid(vrm)).toBe(true);
    const nextHand = vrm.humanoid.getNormalizedBoneNode("rightHand");
    expect(nextHand).not.toBe(firstHand);
    await view.render(1);

    const attached = attachedProps(vrm);
    expect(attached).toHaveLength(1);
    expect(attached[0]?.parent).toBe(nextHand);
    expect(propChildren(firstHand)).toEqual([]);

    // 리비전이 계속 올라도 같은 규칙이 지켜진다.
    expect(rebuildStudioVrmNormalizedHumanoid(vrm)).toBe(true);
    const thirdHand = vrm.humanoid.getNormalizedBoneNode("rightHand");
    await view.render(2);
    expect(attachedProps(vrm).map((group) => group.parent)).toEqual([thirdHand]);
  });

  it("moves the prop to the newly chosen bone instead of leaving it on the previous one", async () => {
    const vrm = createAuthoringPoseVrm();
    const view = await mountProp(vrm);
    await view.render(0);
    const hand = vrm.humanoid.getNormalizedBoneNode("rightHand");
    expect(propChildren(hand)).toHaveLength(1);

    // 「장착 부위」를 오른손에서 머리로 바꾼다(포털 컨테이너만 바뀌고 리그 리비전은 그대로).
    await view.render(0, { ...RIGHT_HAND, bone: "head" });
    expect(propChildren(vrm.humanoid.getNormalizedBoneNode("head"))).toHaveLength(1);
    expect(propChildren(hand)).toEqual([]);
  });
});
