import type { Object3D } from "three";

import type { StudioBg3dSixPassActorPixels } from "../workspace/shared-3d-insert-contract";

export type { StudioBg3dSixPassActorPixels } from "../workspace/shared-3d-insert-contract";
type Source = Omit<StudioBg3dSixPassActorPixels, "pixels">;
const mounted = new WeakMap<Object3D, Source>();
const byScene = new WeakMap<Object3D, Map<Object3D, Source>>();

function sceneOf(object: Object3D) {
  let node = object;
  while (node.parent && !("isScene" in node && node.isScene === true)) node = node.parent;
  return node;
}

/** 파일의 userData와 분리해 편집 세션이 실제로 마운트한 배우만 식별한다. */
export function registerStudioSixPassActor(object: Object3D | null, actor: Source) {
  if (!object) return;
  const source = { elementId: actor.elementId, sourceHash: actor.sourceHash, placementHash: actor.placementHash };
  const scene = sceneOf(object);
  const cast = byScene.get(scene) ?? new Map<Object3D, Source>();
  byScene.set(scene, cast);
  cast.set(object, source);
  mounted.set(object, source);
  return () => {
    if (cast.get(object) === source) cast.delete(object);
    if (mounted.get(object) === source) mounted.delete(object);
  };
}

/** 같은 원고라도 촬영하는 장면의 배치만 읽는다. 배경과 다른 뷰포트의 메시를 순회하지 않는다. */
export function studioMountedActorForCamera(camera: Object3D, actor: Source): Object3D | undefined {
  const scene = sceneOf(camera);
  const cast = byScene.get(scene);
  if (!cast) return;
  let found: Object3D | undefined;
  for (const [object, source] of cast) {
    if (source.elementId !== actor.elementId || mounted.get(object) !== source || sceneOf(object) !== scene) continue;
    if (found || source.sourceHash !== actor.sourceHash || source.placementHash !== actor.placementHash) return;
    found = object;
  }
  return found;
}
export function studioSixPassActorForObject(object: Object3D): Source | undefined {
  for (let entry: Object3D | null = object; entry; entry = entry.parent) {
    const actor = mounted.get(entry);
    if (actor) return actor;
  }
  return undefined;
}

export function assertStudioSixPassActorCoverage(expected: readonly Source[], actual: readonly StudioBg3dSixPassActorPixels[] | undefined, area: number) {
  if (!expected.length || expected.length > 12 || !actual || actual.length !== expected.length
    || new Set(expected.map(actor => actor.elementId)).size !== expected.length || new Set(actual.map(actor => actor.elementId)).size !== actual.length
    || actual.reduce((total, actor) => total + actor.pixels, 0) > area) throw new Error("고정 컷과 렌더된 배우 목록이 달라요.");
  for (const actor of expected) {
    const matched = actual.find(entry => entry.elementId === actor.elementId);
    if (!matched || matched.sourceHash !== actor.sourceHash || matched.placementHash !== actor.placementHash
      || !Number.isSafeInteger(matched.pixels) || matched.pixels <= 0) throw new Error("화면에 보이지 않거나 원본·배치가 달라진 배우가 있어요. 컷 카메라와 모델을 확인해 주세요.");
  }
}
