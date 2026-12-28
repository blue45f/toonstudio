import { propDefById } from "./studio-vrm-props";

export function studioFurnitureSaveNotice(bt: (ko: string, en: string) => string) {
  return bt(
    "인물을 원고에 저장해요. 이 탭에 같은 인물과 가구의 초안이 있으면 이어서 열어요. 가구는 장면을 원고에 적용해야 저장돼요.",
    "Save the character and resume a matching draft in this tab. Apply the scene to the manuscript to save the furniture.",
  );
}

/** 공간을 차지하는 모델은 새로 고를 때 장면 물체로 다룬다. 기존의 본·좌석 맞춤은 원고에서 그대로 읽는다. */
export function isStudioSceneOnlyProp(id: string): boolean {
  return id.startsWith("blender_") && propDefById(id)?.category === "body";
}
