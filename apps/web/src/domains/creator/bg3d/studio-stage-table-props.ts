import { OBSERVATORY_KEY, PETAL_CUP, FOLDING_CAMERA } from "../contracts/studio-bg3d-attributed-props";
import { createStageDisplayModel } from "./studio-stage-workshop";

/** 상판에 놓을 때와 단독 소품으로 고를 때 같은 실측 크기와 원본을 사용한다. */
export const TABLE_PROP_MODELS = Object.freeze({
  "eclipse-key": createStageDisplayModel(
    OBSERVATORY_KEY, [0.072996, 0.016299, 0.155], "천문대 열쇠",
    "금빛 고리에 남색 별자리를 새긴 긴 열쇠. 책상에 놓고 단서를 찾는 장면을 연출해 보세요.",
    "A brass key with a midnight-blue star dial, laid flat on a desk.",
    ["천문대", "단서", "열쇠", "별자리", "금색", "비밀", "key"], "tabletop", "fantasy",
  ),
  "cafe-handled-cup": createStageDisplayModel(
    PETAL_CUP, [0.128223, 0.07, 0.095858], "꽃잎 찻잔",
    "금테와 파란 꽃잎을 두른 흰 찻잔. 위에서 보면 바닥에 작은 꽃이 보여요.",
    "A gold-rimmed porcelain cup with cobalt petals and a flower inside.",
    ["컵", "찻잔", "도자기", "티타임", "카페", "꽃", "머그", "tea", "cup"], "tabletop", "retail",
  ),
  "album-camera": createStageDisplayModel(
    FOLDING_CAMERA, [0.164289, 0.09, 0.086284], "접이식 필름카메라",
    "남색 몸체와 황동 다이얼, 주름진 가죽 덮개가 달린 필름카메라예요.",
    "A folding camera with navy leather bellows, a brass dial and a glass lens.",
    ["필름", "카메라", "사진", "빈티지", "사진관", "취미", "camera", "photo"], "tabletop", "urban",
  ),
});

export const STAGE_TABLE_PROPS = Object.freeze(Object.values(TABLE_PROP_MODELS));
