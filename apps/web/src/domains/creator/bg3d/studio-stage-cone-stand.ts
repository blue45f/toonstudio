import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, type Matrix4, type Object3D } from "three";

import { STAGE_GELATO } from "./studio-stage-character-props";
import { calculateStudioBg3dThreeWorldMatrix, type StudioBg3dThreeHierarchyEntity } from "./studio-bg3d-three-hierarchy";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES } from "../contracts/studio-bg3d-scene-document-constants";
import type { StudioBg3dHandGrip, StudioBg3dTransform } from "./studio-bg3d-scene-document-types";

const gelatoHash = "sha256:" + STAGE_GELATO.sha256;
const floorTolerance = 0.1;
const uprightCosine = 0.99999;

interface DisplayPose extends Pick<StudioBg3dTransform, "position" | "rotation"> {
  readonly parentId?: string | null;
  readonly handGrip?: StudioBg3dHandGrip;
}

/** 편집 중에는 부모가 있는 젤라토의 조상만 읽는다. 끊어지거나 순환한 계층의 높이는 추측하지 않는다. */
export function stageConeStandWorldMatrix(
  hash: string | undefined,
  model: StudioBg3dThreeHierarchyEntity & DisplayPose,
  findParent: (id: string) => StudioBg3dThreeHierarchyEntity | undefined,
): Matrix4 | null {
  if (hash !== gelatoHash || model.handGrip || !model.parentId) return null;
  const chain: StudioBg3dThreeHierarchyEntity[] = [model];
  const seen = new Set([model.id]);
  let parentId: string | null | undefined = model.parentId;
  while (parentId) {
    if (seen.has(parentId) || chain.length >= STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES) return null;
    const parent = findParent(parentId);
    if (!parent || parent.id !== parentId) return null;
    seen.add(parentId);
    chain.push(parent);
    parentId = parent.parentId;
  }
  return calculateStudioBg3dThreeWorldMatrix(chain, model.id);
}

/** 손을 놓아도 소품은 손 높이에 남는다. 바닥 가까이 세운 경우에만 받침이 필요하다. */
export function shouldShowStageConeStand(hash: string | undefined, pose: DisplayPose, world?: Matrix4 | null) {
  if (hash !== gelatoHash || pose.handGrip) return false;
  if (pose.parentId) {
    if (!world || !world.elements.every(Number.isFinite) || Math.abs(world.elements[13]) > floorTolerance) return false;
    // 부모의 축척을 제거한 월드 상향 축을 비교한다. 기울어진 부모를 자식이 상쇄할 수도 있다.
    const e = world.elements;
    return e[5] / Math.hypot(e[4], e[5], e[6]) > uprightCosine;
  }
  if (!(Math.abs(pose.position[1]) <= floorTolerance)) return false;
  const [x, y, z] = pose.rotation;
  // XYZ 회전 후 위를 향하는 축의 Y 성분. 뒤로 돌린 콘의 [π, 0, π]도 수직이다.
  return Math.cos(x) * Math.cos(z) - Math.sin(x) * Math.sin(y) * Math.sin(z) > uprightCosine;
}

const porcelain = 0xfff5e5;
const blush = 0xf5a8ad;
const rose = 0xb83e59;
const gold = 0xdd994f;
const glint = 0xffdf8d;
const bronze = 0x8f482c;

// 반지름, 높이, 색, 꽃잎 돌출량을 mm 기준 단면에 기록한다.
type Profile = readonly (readonly [number, number, number, number?])[];

const saucer: Profile = [
  [3.5, 1.2, bronze], [28, 0, rose], [32, 0, rose], [33, 1.8, blush],
  [42, 3.2, porcelain, 2], [46, 5, blush, 4], [47, 7, gold, 4],
  [46.5, 8.3, glint, 4], [45, 8.6, gold, 4], [44, 7, porcelain, 4],
  [40, 5.4, porcelain, 2], [38, 5.2, blush, 2], [37, 5.1, rose, 2], [36, 5, porcelain, 2],
  [28, 4.8, porcelain], [24, 5, blush],
  [22, 6, gold], [21, 8, glint], [12, 8, gold], [8, 9.5, glint], [4.8, 9, bronze],
];

// 68mm 높이의 와플 요철은 반지름 12.2~13.9mm다. 지지 링의 안쪽만 봉긋하게 좁힌다.
const collar: Profile = [
  [14.2, 62, bronze], [18, 62, bronze], [20, 63.5, gold], [20, 65, glint],
  [19, 66, rose], [20, 70, blush], [21.5, 71, gold], [21.5, 72.5, glint],
  [20, 73.5, gold], [16.5, 73.5, porcelain], [15, 71, porcelain], [13.4, 68, gold],
];

const stem: Profile = [
  [2.5, 7, bronze], [3, 9, glint], [1.65, 12, gold], [1.6, 20, glint],
  [1.6, 29, gold], [1.6, 35, glint], [1.6, 41, glint], [1.6, 50, gold],
  [1.65, 58, glint], [2.9, 61, gold], [2, 63, bronze],
];

/** 접시와 네 지지대, 윗고리를 정점 색이 있는 메시 하나로 그린다. */
export function createStageConeStand() {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const tint = new Color();
  function turn(profile: Profile, segments: number, support?: number) {
    const first = positions.length / 3;
    profile.forEach(([radius, height, color, petal = 0], row) => {
      const arm = support === undefined ? 0 : 16.7 + 9 * Math.sin(Math.PI * (height - 7) / 56);
      const x = arm * Math.cos(support ?? 0), z = arm * Math.sin(support ?? 0);
      tint.setHex(color);
      for (let i = 0; i < segments; i++) {
        const angle = i * 2 * Math.PI / segments;
        const r = radius + petal * (1 + Math.cos(8 * angle)) / 2;
        positions.push((x + r * Math.cos(angle)) / 1000, height / 1000, (z + r * Math.sin(angle)) / 1000);
        colors.push(tint.r, tint.g, tint.b);
        if (support !== undefined && row === profile.length - 1) continue;
        const base = first + row * segments;
        const top = first + ((row + 1) % profile.length) * segments;
        const j = (i + 1) % segments;
        indices.push(base + i, top + i, base + j, base + j, top + i, top + j);
      }
    });
  }
  turn(saucer, 48);
  turn(collar, 32);
  for (let i = 0; i < 4; i++) turn(stem, 8, Math.PI / 4 + i * Math.PI / 2);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.08 });
  const mesh = new Mesh(geometry, material);
  mesh.name = "토끼 젤라토 받침";
  return mesh;
}

/** 크기를 정규화한 복제본에만 더해 위치와 축척을 그대로 따라가게 한다. */
export function attachStageConeStand(root: Object3D) {
  const stand = createStageConeStand();
  const source = root.getObjectByProperty("isMesh", true);
  stand.castShadow = source?.castShadow ?? false;
  stand.receiveShadow = source?.receiveShadow ?? false;
  // 원본 GLB에 없는 면은 채색·스냅 대상에서 제외한다.
  stand.raycast = () => undefined;
  root.add(stand);
  return () => {
    stand.removeFromParent();
    stand.geometry.dispose();
    stand.material.dispose();
  };
}
