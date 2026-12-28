import { OBSERVATORY_KEY, PETAL_CUP, FOLDING_CAMERA, MAGNOLIA_VASE, LEATHER_SATCHEL } from "../contracts/studio-bg3d-attributed-props";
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
  "clay-flower-vase": createStageDisplayModel(
    MAGNOLIA_VASE, [0.172664, 0.237, 0.181453], "목련문 청자 꽃병",
    "비취빛 몸체에 흰 목련 한 송이가 피어 있어요. 뒤로 돌리면 작은 꽃봉오리가 보여요.",
    "A rounded celadon vase with a porcelain magnolia and a bud on the reverse.",
    ["꽃병", "목련", "화병", "도자기", "청자", "꽃", "장식", "vase", "flower"], "tabletop", "retail",
  ),
  "ceramic-courier": createStageDisplayModel(
    LEATHER_SATCHEL, [0.314818, 0.266, 0.122862], "가죽 공구 가방",
    "도구를 담아 작업실로 향해 보세요. 황동 버클과 손바느질 자국이 있는 가죽 가방이에요.",
    "A stitched leather tool bag with a curved handle, a brass clasp and a zip pocket.",
    ["가방", "공방", "공구", "수납", "가죽", "출근", "버클", "satchel", "bag"], "tabletop", "urban",
  ),
});

export const STAGE_TABLE_PROPS = Object.freeze(Object.values(TABLE_PROP_MODELS));
