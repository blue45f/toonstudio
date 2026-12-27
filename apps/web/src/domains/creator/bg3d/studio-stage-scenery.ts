import { ARCHIVE_WINDOW, CERAMIC_MARKET, PHOTO_STOREFRONT, HANOK_TEAHOUSE } from "../contracts/studio-bg3d-attributed-props";
import { createStageDisplayModel, WORKSHOP_BACKDROP } from "./studio-stage-workshop";

/** 정면이 +Z인 실측 배경이다. 배치와 교체, 검수, 로딩이 같은 크기와 파일을 참조한다. */
const scenery = [
  createStageDisplayModel(
    ARCHIVE_WINDOW, [3.865985, 2.89, 0.487972], "천문 서가",
    "별자리 창문과 서가 사이에 금빛 천체 모형과 등불을 놓았어요.",
    "A brass orrery and warm lamps frame an observatory window lined with books.",
    ["서재", "천문대", "별자리", "책장", "관측소", "서가", "판타지", "library", "observatory"], "prop", "fantasy",
  ),
  createStageDisplayModel(
    CERAMIC_MARKET, [3.019643, 2.1, 0.997824], "주말 도자기 노점",
    "차양 아래 화병과 접시를 늘어놓은 나무 가판대. 앞에 손님을 세워 보세요.",
    "A striped awning shades a display of vases, flowers and hand-thrown plates.",
    ["시장", "가판대", "길거리", "거리", "꽃병", "도자기", "노점", "벼룩시장", "market", "stall"], "prop", "retail",
  ),
  createStageDisplayModel(
    PHOTO_STOREFRONT, [3.679715, 2.75, 0.859956], "밤거리 사진관",
    "주황색 차양과 금빛 커튼, 카메라 간판이 있는 동네 사진관이에요.",
    "A midnight-blue photo studio with a fabric awning, lanterns and gold curtains.",
    ["커튼", "사진관", "골목", "가게", "야경", "도시", "사진", "studio", "camera", "twilight"], "prop", "urban",
  ),
  createStageDisplayModel(
    HANOK_TEAHOUSE, [5.458984, 3.504, 1.624286], "한옥 찻집 마루",
    "등불이 걸린 처마 아래 찻상과 매화가 놓여 있어요. 열린 문 가운데 두 사람을 세워 보세요.",
    "Lanterns hang above a tea tray and plum blossoms on a wooden veranda with sliding lattice doors.",
    ["한옥", "전통", "찻집", "다과", "마루", "기와", "처마", "마당", "사극", "hanok", "teahouse"], "prop", "heritage",
  ),
];

export const STAGE_BACKDROPS = Object.freeze([WORKSHOP_BACKDROP, ...scenery]);
export const STAGE_SCENERY_ASSETS = Object.freeze(scenery.map(({ asset }) => asset));
