import { SkinnedMesh, Vector3, type Object3D } from "three";

import type { VRM } from "@pixiv/three-vrm";

/** 화면에 그려지는 살갗 메시. 빛을 쏘아 볼 수 있게 경계를 지금 자세로 맞춘다. */
export function drawnSkin(vrm: VRM): SkinnedMesh[] {
  const meshes: SkinnedMesh[] = [];
  vrm.scene.updateMatrixWorld(true);
  vrm.scene.traverseVisible((node) => {
    if (!(node instanceof SkinnedMesh)) return;
    node.computeBoundingSphere();
    meshes.push(node);
  });
  return meshes;
}

/** 정점을 가장 많이 끌고 가는 뼈가 어느 사람 관절에 딸렸는지 알려 주는 함수. */
export function skinOwner(vrm: VRM, mesh: SkinnedMesh): (vertex: number) => string {
  const names = new Map<Object3D, string>(Object.entries(vrm.humanoid.rawHumanBones).map(([name, bone]) => [bone.node, name]));
  const owners = mesh.skeleton.bones.map((bone) => {
    let node: Object3D | null = bone;
    while (node && !names.has(node)) node = node.parent;
    return node ? names.get(node)! : "";
  });
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  return (vertex) => {
    let heaviest = 0;
    for (let slot = 1; slot < 4; slot += 1) {
      if (skinWeight!.getComponent(vertex, slot) > skinWeight!.getComponent(vertex, heaviest)) heaviest = slot;
    }
    return owners[skinIndex!.getComponent(vertex, heaviest)]!;
  };
}

/** 그 손의 살갗 정점이 화면에 놓인 자리. */
export function handSkin(vrm: VRM, hand: "leftHand" | "rightHand"): Vector3[] {
  const isHand = new RegExp(`^${hand === "leftHand" ? "left" : "right"}(?:Hand|Thumb|Index|Middle|Ring|Little)`, "u");
  return drawnSkin(vrm).flatMap((mesh) => {
    const owner = skinOwner(vrm, mesh);
    const points: Vector3[] = [];
    for (let vertex = 0; vertex < mesh.geometry.attributes.position!.count; vertex += 1) {
      if (isHand.test(owner(vertex))) points.push(mesh.getVertexPosition(vertex, new Vector3()).applyMatrix4(mesh.matrixWorld));
    }
    return points;
  });
}

/** `place`에서 그 손의 가장 가까운 살갗까지(cm). */
export function handSkinDistance(vrm: VRM, hand: "leftHand" | "rightHand", place: Vector3): number {
  return Math.min(...handSkin(vrm, hand).map((point) => point.distanceTo(place))) * 100;
}
