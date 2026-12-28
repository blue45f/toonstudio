import { propDefById } from "./studio-vrm-props";

/** 공간을 차지하는 모델은 새로 고를 때 장면 물체로 다룬다. 기존의 본·좌석 맞춤은 원고에서 그대로 읽는다. */
export function isStudioSceneOnlyProp(id: string): boolean {
  return id.startsWith("blender_") && propDefById(id)?.category === "body";
}
