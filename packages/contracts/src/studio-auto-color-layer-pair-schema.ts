import { z } from "zod";

import { isStudioAutoColorLayerPair, type StudioAutoColorLayerPair } from "./studio-auto-color-layer-pair";

/** 엄격한 키·ID·버전 검사를 공유하고 저장 객체는 호출자의 가변 참조와 분리한다. */
export const StudioAutoColorLayerPairSchema = z.custom<StudioAutoColorLayerPair>(
  isStudioAutoColorLayerPair, "자동채색 결과의 레이어 연결이 올바르지 않아요.",
).transform(value => structuredClone(value));
