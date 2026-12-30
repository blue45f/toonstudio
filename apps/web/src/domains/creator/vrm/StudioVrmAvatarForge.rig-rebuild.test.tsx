// @vitest-environment jsdom
// 체형 비율을 바꾸면 비율 리그가 three-vrm 정규화 휴머노이드를 통째로 새로 만든다
// (`rebuildStudioVrmNormalizedHumanoid`: 새 `Normalized_*` 본, 옛 루트는 장면에서 떨어짐). 포지 헤어는
// 정규화 머리 본에 포털로 붙으므로, 리그 리비전이 바뀐 뒤에는 **새** 머리 본에 붙어 장면에 남아 있어야 한다.
// 회귀: R3F v9 `createPortal` 은 컨테이너가 바뀐 첫 커밋에서 이전 컨테이너(떨어진 옛 머리 본)에 자식을 붙여,
// 헤어가 만들어지고도 화면에서 사라졌다(문서·요약 막대는 헤어를 그대로 가리킴).

import { act, createRoot, extend, getRootState } from "@react-three/fiber";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";

import { StudioVrmAvatarForge } from "./StudioVrmAvatarForge";
import { createAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { createStudioVrmAvatarForgeFaceController } from "./studio-vrm-avatar-forge-face-controller";
import { applyStudioVrmCostumeState } from "./studio-vrm-costume-runtime";
import * as partMaterials from "./studio-vrm-custom-part-material";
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
    capabilities: { getMaxAnisotropy: () => 8 },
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

const cleanups: (() => Promise<void>)[] = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mountForge(vrm: VRM, frameloop: "never" | "demand" = "never") {
  const canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  const root = createRoot(canvas);
  await root.configure({
    gl: fakeRenderer(canvas),
    size: { width: 100, height: 100, top: 0, left: 0 },
    frameloop,
    dpr: 1,
  } as never);
  const faceController = createStudioVrmAvatarForgeFaceController();
  const base = createAvatarForgeState();
  const state = { ...base, hair: { ...base.hair, style: "short" as const } };
  const show = async (current: AvatarForgeState, rigRevision = 0, facePreviewKey?: string, model = vrm) => {
    await act(async () => {
      root.render(<StudioVrmAvatarForge vrm={model} state={current} rigRevision={rigRevision}
        faceController={faceController} facePreviewKey={facePreviewKey} />);
    });
  };
  const render = async (rigRevision: number, facePreviewKey?: string, amount?: number, model = vrm) => {
    const current = amount === undefined ? state : { ...state, semanticFaceMorphs: { eyeSize: amount, mouthWidth: amount } };
    await show(current, rigRevision, facePreviewKey, model);
  };
  const unmount = async () => {
    if (!canvas.isConnected) return;
    await act(async () => { root.unmount(); });
    canvas.remove();
  };
  cleanups.push(unmount);
  return { render, unmount, show, state };
}

describe("StudioVrmAvatarForge after the proportion rig rebuilds the normalized humanoid", () => {
  it("원본 헤어를 숨겨도 직접 만든 가닥과 그 윤곽은 남고 원래 가려진 메시를 드러내지 않는다", async () => {
    const vrm = createAuthoringPoseVrm();
    const strand = (name: string) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      mesh.name = name;
      mesh.material.name = "Hair Groom";
      return mesh;
    };
    const original = strand("Hair_Back");
    const hidden = strand("Hair_Side");
    hidden.visible = false;
    const guide = strand("character-hair-groom:bang");
    guide.userData.characterAuthoringDerivative = "groom";
    const outline = strand("character-hair-groom-outline:bang");
    const group = new THREE.Group();
    group.userData.characterAuthoringDerivative = "groom";
    group.add(outline);
    vrm.scene.add(original, hidden, guide, group);
    const { show, state, unmount } = await mountForge(vrm);
    try {
      const visibility = () => [original, hidden, guide, outline].map(mesh => mesh.visible);
      for (const replaceOriginal of [false, true, false, true]) {
        await show({ ...state, hair: { ...state.hair, replaceOriginal } });
        expect(visibility()).toEqual([!replaceOriginal, false, true, true]);
      }
      await unmount();
      expect(visibility()).toEqual([true, false, true, true]);
    } finally {
      await unmount();
      for (const mesh of [original, hidden, guide, outline]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
  });

  it("상의와 신발을 숨겨도 같은 머리의 명암과 셀 경계를 유지한다", async () => {
    const sample = vi.spyOn(partMaterials, "sampleStudioVrmBodyMtoonProfile");
    const vrm = createAuthoringPoseVrm();
    const panel = (name: string, color: string, toony: number) => {
      const mat = Object.assign(new THREE.MeshBasicMaterial(), {
        isMToonMaterial: true, shadeColorFactor: new THREE.Color(color), shadingToonyFactor: toony,
      });
      mat.name = name;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), mat);
      mesh.name = name;
      vrm.scene.add(mesh);
      return mesh;
    };
    const body = panel("BaseSkin", "#ffede3", 0.75);
    const top = panel("Tops_01_CLOTH", "#8a789a", 0.64);
    const shoes = panel("Shoes_01_CLOTH", "#d7e8f2", 0.64);
    const hidden = panel("alternate", "#000000", 0.4);
    hidden.visible = false;
    const entries = [top, shoes, hidden].map(mesh => ({
      key: mesh.name, label: mesh.name, slot: "tops" as const, mesh,
    }));
    try {
      const view = await mountForge(vrm);
      await view.render(0);
      const baseline = sample.mock.results.at(-1)?.value;
      expect(baseline).toMatchObject({ hasMToon: true, shadingToonyFactor: 0.64 });
      await view.unmount();
      for (const mask of [[top.name, shoes.name], [shoes.name], [top.name, hidden.name]]) {
        applyStudioVrmCostumeState(entries, { hidden: mask, recolor: {} });
        const other = await mountForge(vrm);
        await other.render(0);
        expect(sample.mock.results.at(-1)?.value).toEqual(baseline);
        expect(entries.map(entry => entry.mesh.visible)).toEqual(entries.map(entry => !mask.includes(entry.key)));
        await other.unmount();
      }
    } finally {
      for (const mesh of [top, shoes, body, hidden]) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
  });

  it("장착물을 추가하지 않아도 생성·광택 조절·복귀 시 모발 텍스처에 기기 품질을 적용한다", async () => {
    const vrm = createAuthoringPoseVrm();
    const { show, state } = await mountForge(vrm);
    for (const shine of [state.hair.shine, 0.83, state.hair.shine]) {
      await show({ ...state, hair: { ...state.hair, shine } });
      const hair = attachedForgeGroups(vrm)[0]?.getObjectByName("ToonStudioAvatarForgeHair_AuthoredMerged");
      if (!(hair instanceof THREE.Mesh) || !(hair.material instanceof THREE.ShaderMaterial)) {
        throw new Error("모발 재질을 찾지 못했습니다.");
      }
      for (const key of ["map", "normalMap", "matcapTexture"]) {
        const texture: unknown = hair.material.uniforms[key]?.value;
        expect(texture).toBeInstanceOf(THREE.Texture);
        expect(texture).toMatchObject({ anisotropy: 8 });
      }
    }
  });

  it("그라데이션 조절과 취소는 본체 재질을 다시 읽지 않고 같은 머리의 정점색과 화면만 갱신한다", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const sample = vi.spyOn(partMaterials, "sampleStudioVrmBodyMtoonProfile");
    const vrm = createAuthoringPoseVrm();
    const { show, state } = await mountForge(vrm, "demand");
    await show(state);
    expect(sample).toHaveBeenCalledOnce();
    const [group] = attachedForgeGroups(vrm);
    const view = group && getRootState(group)?.previousRoot?.getState();
    const hair = group?.getObjectByName("ToonStudioAvatarForgeHair_AuthoredMerged");
    if (!group || !view || !(hair instanceof THREE.Mesh)) throw new Error("생성 헤어가 화면에 붙지 않았습니다.");
    const geometry: THREE.BufferGeometry = hair.geometry;
    const colors = geometry.getAttribute("color");
    const initial = colors.array.slice();
    const material = hair.material;
    const moved = { ...state, hair: { ...state.hair, gradientPosition: 0.25 } };
    const softened = { ...moved, hair: { ...moved.hair, gradientSoftness: 0.4 } };
    let previous = initial;
    let tick = 0;
    for (const input of [moved, softened, state]) {
      view.advance(tick++);
      await show(input);
      expect(view.internal.frames).toBe(1);
      expect(group.getObjectByName("ToonStudioAvatarForgeHair_AuthoredMerged")).toBe(hair);
      expect(hair.material).toBe(material);
      expect(hair.geometry).toBe(geometry);
      expect(colors.array.some((value, index) => value !== previous[index])).toBe(true);
      previous = colors.array.slice();
    }
    expect(colors.array.every((value, index) => value === initial[index])).toBe(true);
    expect(sample).toHaveBeenCalledOnce();

    const dyed = { ...moved, hair: { ...moved.hair, baseColor: "#663355" } };
    await show(dyed);
    expect(sample).toHaveBeenCalledTimes(2);
    const longer = { ...dyed, hair: { ...dyed.hair, length: 1.25 } };
    await show(longer);
    expect(sample).toHaveBeenCalledTimes(3);
    await show(longer, 1);
    expect(sample).toHaveBeenCalledTimes(4);
  });

  it("같은 포털은 프레임을 예약하지 않고 염색·원본 가시성·얼굴·몸 회전은 갱신한다", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const vrm = createAuthoringPoseVrm();
    const { show, state } = await mountForge(vrm, "demand");
    await show(state);
    const [group] = attachedForgeGroups(vrm);
    // 포털 내부 상태에는 최초 마운트의 프레임 수가 남는다. 실제로 화면을 그리는 상위 캔버스를 본다.
    const view = group && getRootState(group)?.previousRoot?.getState();
    if (!group || !view) throw new Error("헤어 포털이 뷰포트에 붙지 않았습니다.");
    expect(view.internal.active).toBe(true);
    const data = group.userData;
    const hair = group.getObjectByName("ToonStudioAvatarForgeHair_AuthoredMerged");
    view.advance(0);
    await show({ ...state, hair: { ...state.hair }, face: { ...state.face } });
    expect(group.userData).toBe(data);
    expect(view.internal.frames).toBe(0);

    const dyed = { ...state, hair: { ...state.hair, baseColor: "#873670" } };
    await show(dyed);
    expect(view.internal.frames).toBe(1);
    expect(group.userData).not.toBe(data);
    expect(group.getObjectByName("ToonStudioAvatarForgeHair_AuthoredMerged")).toBe(hair);
    const visible = { ...dyed, hair: { ...dyed.hair, replaceOriginal: !dyed.hair.replaceOriginal } };
    view.advance(1);
    await show(visible);
    expect(view.internal.frames).toBe(1);
    const face = { ...visible, face: { ...visible.face, headWidth: 1.1 } };
    view.advance(2);
    await show(face);
    expect(view.internal.frames).toBe(1);
    view.advance(3);
    vrm.scene.rotation.y += 0.5;
    await show(face);
    expect(view.internal.frames).toBe(1);
    view.advance(4);
    await show(face);
    expect(view.internal.frames).toBe(0);
  });

  it("같은 카메라의 조절만 이어 쓰고 리그·카메라·모델 교체 및 캡처 전환 시 정리한다", async () => {
    function character() {
      const vrm = createAuthoringPoseVrm();
      const source = new THREE.BufferGeometry().copy(new THREE.SphereGeometry(0.13, 24, 18));
      const face = new THREE.Mesh(source);
      face.name = "FaceSkin";
      face.position.y = 1.73;
      vrm.scene.add(face);
      for (const x of [-0.04, 0.04]) {
        const eye = new THREE.Mesh(new THREE.BufferGeometry().copy(new THREE.SphereGeometry(0.017, 12, 8)));
        eye.name = "EyeWhite";
        eye.position.set(x, 1.76, 0.11);
        vrm.scene.add(eye);
      }
      return { vrm, face, source };
    }
    const { vrm, face, source } = character();
    const view = await mountForge(vrm);
    await view.render(0, "portrait", 0.4);
    const first = face.geometry;
    expect(first).not.toBe(source);
    const dispose = vi.fn();
    first.addEventListener("dispose", dispose);
    await view.render(0, "portrait", -0.6);
    expect(face.geometry).toBe(first);
    expect(dispose).not.toHaveBeenCalled();
    await view.render(0, "profile", -0.6);
    expect(dispose).toHaveBeenCalledOnce();
    const profile = face.geometry;
    expect(profile).not.toBe(first);
    expect(rebuildStudioVrmNormalizedHumanoid(vrm)).toBe(true);
    await view.render(1, "profile", -0.6);
    expect(face.geometry).not.toBe(profile);
    const next = character();
    await view.render(1, "profile", -0.6, next.vrm);
    expect(face.geometry).toBe(source);
    const second = next.face.geometry;
    expect(second).not.toBe(next.source);
    await view.render(1, undefined, -0.6, next.vrm);
    expect(next.face.geometry).not.toBe(second);
    const captured = next.face.geometry;
    await view.render(1, undefined, 0.4, next.vrm);
    expect(next.face.geometry).not.toBe(captured);
    await view.render(1, "profile", undefined, next.vrm);
    expect(next.face.geometry).toBe(next.source);
    await view.render(1, "profile", 0.8, next.vrm);
    const finalDispose = vi.fn();
    next.face.geometry.addEventListener("dispose", finalDispose);
    await view.unmount();
    expect(finalDispose).toHaveBeenCalledOnce();
    expect(next.face.geometry).toBe(next.source);
  });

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
