import { STUDIO_BUNDLE_BG_SCENES } from "./catalog/studio-bundle-backgrounds";
import { STUDIO_ILLUSTRATION_BG_SCENES } from "./catalog/studio-illustration-pack";
import { isFeaturedStudio2dScene, isRecommendedStudio2dScene } from "./workspace/studio-2d-asset-quality";
import cc0SceneManifest from "./workspace/studio-2d-cc0-scene-manifest.json";
import { GENERATED_GPT25_BG_SCENES } from "./workspace/studio-2d-generated-backgrounds";
import { VECTOR_BG_SCENES, type BgScene } from "./workspace/vector-bg-scenes";

export type { BgScene };

const LEGACY_RASTER_BG_SCENES: BgScene[] = [
  { id: "webtoon-classroom", label: "웹툰 교실 (일러스트)", genre: "daily", imgSrc: "/assets/studio/backgrounds/webtoon_classroom.jpg", width: 1024, height: 1024 },
  { id: "webtoon-street", label: "웹툰 노을 거리 (일러스트)", genre: "daily", imgSrc: "/assets/studio/backgrounds/webtoon_street.jpg", width: 1024, height: 1024 },
  { id: "webtoon-corridor", label: "웹툰 저녁 복도 (일러스트)", genre: "daily", imgSrc: "/assets/studio/backgrounds/webtoon_corridor.jpg", width: 1024, height: 1024 },
  { id: "webtoon-palace", label: "웹툰 판타지 왕실 (일러스트)", genre: "fantasy", imgSrc: "/assets/studio/backgrounds/webtoon_palace.jpg", width: 1024, height: 1024 },
  { id: "webtoon-cafe", label: "웹툰 예쁜 카페 (일러스트)", genre: "daily", imgSrc: "/assets/studio/backgrounds/webtoon_cafe.jpg", width: 1024, height: 1024 },
  { id: "webtoon-rooftop-sunset", label: "웹툰 노을 옥상 (AI)", genre: "romance", imgSrc: "/assets/studio/backgrounds/webtoon_rooftop_sunset.png", width: 1672, height: 941 },
  { id: "webtoon-neon-alley", label: "웹툰 비 오는 네온 골목 (AI)", genre: "daily", imgSrc: "/assets/studio/backgrounds/webtoon_neon_alley.png", width: 1536, height: 1024 },
  { id: "webtoon-creator-room", label: "웹툰 창작자 방 (AI)", genre: "daily", imgSrc: "/assets/studio/backgrounds/webtoon_creator_room.png", width: 1536, height: 1024 },
  { id: "webtoon-moonlit-forest", label: "웹툰 달빛 숲길 (AI)", genre: "fantasy", imgSrc: "/assets/studio/backgrounds/webtoon_moonlit_forest.png", width: 1536, height: 1024 },
];

export const CURATED_CC0_BG_SCENES: readonly BgScene[] = Object.freeze(
  cc0SceneManifest.assets.map(({ id, label, genre, src, width, height }) => Object.freeze({
    id,
    label,
    genre,
    imgSrc: src,
    width,
    height,
  })),
);

/**
 * Kept only so older saved documents and explicit migration tools can resolve the previous IDs.
 * These scenes are intentionally absent from the default picker because they are small, visually
 * awkward, contain baked-in people/text, or do not have a sufficiently clear source record.
 */
const GENERATED_GPT25_REPLACEMENT_IDS = new Set(
  GENERATED_GPT25_BG_SCENES.map((scene) => scene.id),
);

export const BG_SCENE_COMPATIBILITY_LIBRARY: readonly BgScene[] = Object.freeze(
  LEGACY_RASTER_BG_SCENES.filter(
    (scene) => !GENERATED_GPT25_REPLACEMENT_IDS.has(scene.id) && !isRecommendedStudio2dScene(scene),
  ),
);

const REVIEWED_LEGACY_BG_SCENES = LEGACY_RASTER_BG_SCENES.filter(isRecommendedStudio2dScene);

/** Default picker catalog: reviewed high-resolution raster references plus resolution-independent vectors. */
export const BG_SCENES: BgScene[] = [
  ...REVIEWED_LEGACY_BG_SCENES,
  ...CURATED_CC0_BG_SCENES,
  ...GENERATED_GPT25_BG_SCENES,
  ...STUDIO_ILLUSTRATION_BG_SCENES,
  ...STUDIO_BUNDLE_BG_SCENES,
  ...VECTOR_BG_SCENES,
];

/** Full resolver catalog for migrations and compatibility checks; do not pass this to the default picker. */
export const ALL_BG_SCENES: readonly BgScene[] = Object.freeze([
  ...BG_SCENES,
  ...BG_SCENE_COMPATIBILITY_LIBRARY,
]);

// ── 장르 분류 통일 + 표시 우선순위 ──────────────────────────
// BG_SCENES(영문 genre)와 BG_SCENES_EXTRA(한글 genre) 표기를 한 체계로 정규화하고
// 배경 메뉴에서 장르별로 묶어 일관된 순서로 보여주기 위한 헬퍼.
const BG_GENRE_MAP: Record<string, string> = {
  daily: "일상·학원", 일상: "일상·학원", 학원: "일상·학원",
  romance: "로맨스", 로맨스: "로맨스",
  fantasy: "판타지", 판타지: "판타지",
  wuxia: "무협·사극", 무협: "무협·사극", 사극: "무협·사극",
  sf: "SF·사이버펑크", SF: "SF·사이버펑크", 사이버펑크: "SF·사이버펑크",
  드라마: "드라마",
  모험: "모험·액션", 액션: "모험·액션",
  공포: "공포·스릴러", 스릴러: "공포·스릴러",
};

// 메뉴에 노출할 장르 순서(우선순위). 매핑되지 않은 건 "기타"로 맨 뒤.
export const BG_GENRE_ORDER = [
  "일상·학원",
  "로맨스",
  "판타지",
  "무협·사극",
  "SF·사이버펑크",
  "드라마",
  "모험·액션",
  "공포·스릴러",
  "기타",
] as const;

export function bgGenreOf(scene: BgScene): string {
  return BG_GENRE_MAP[scene.genre] ?? "기타";
}

// 모든 배경을 장르별로 묶어 우선순위 순서로 정렬한 그룹 배열을 반환.
// 각 그룹 안에서는 래스터 이미지 다음에 벡터를 배치한다. 파일 형식은 품질 판정이 아니다.
export function groupBgScenes(scenes: BgScene[]): { genre: string; scenes: BgScene[] }[] {
  const buckets = new Map<string, BgScene[]>();
  for (const scene of scenes) {
    const genre = bgGenreOf(scene);
    const list = buckets.get(genre) ?? [];
    list.push(scene);
    buckets.set(genre, list);
  }
  const order = (g: string) => {
    const i = BG_GENRE_ORDER.indexOf(g as (typeof BG_GENRE_ORDER)[number]);
    return i === -1 ? BG_GENRE_ORDER.length : i;
  };
  return [...buckets.entries()]
    .map(([genre, list]) => ({
      genre,
      scenes: list.slice().sort((a, b) => (a.imgSrc ? 0 : 1) - (b.imgSrc ? 0 : 1)),
    }))
    .sort((a, b) => order(a.genre) - order(b.genre));
}

// 추천은 원본 픽셀 크기와 개별 시각 검수 원장이 뒷받침하는 경우만 노출한다.
// 소형 원본/미확인 소재는 삭제하지 않고 장르별 목록에 보존한다.
export function bgSceneSections(scenes: BgScene[]): { genre: string; scenes: BgScene[] }[] {
  const featured = scenes.filter(isFeaturedStudio2dScene);
  const rest = scenes.filter((s) => !isFeaturedStudio2dScene(s));
  return [...(featured.length ? [{ genre: "추천", scenes: featured }] : []), ...groupBgScenes(rest)];
}
