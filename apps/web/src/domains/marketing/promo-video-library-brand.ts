/**
 * 홍보 영상 자료실의 브랜드 카테고리 보관 항목(총 41편: 17~23차 파도분 26편 +
 * 아틀리에 팀 6장면 9편 + 공방 시그니처 6편) — 통합 레지스트리
 * promo-video-library.ts가 소스 파일 800줄 상한에 닿아, 페이지 카테고리
 * (promo-video-library-pages.ts)와 같은 방식으로 브랜드 보관 항목의 표시
 * 항목을 이 파일로 분리해 관리한다. 전부 생성형 AI로 만든 개념 영상이고,
 * 아직 표면에 배선하지 않은 자료실 보관분이다. 클립 규격의 정본은
 * brand-clips.ts다. 18차 파도부터는 클립 길이가 편마다 달라, 길이를
 * 항목마다 실측으로 적는다.
 */
import {
  ATELIER_CRAFT_CHARACTER_MAQUETTE_CLIP,
  ATELIER_CRAFT_COLOR_SWATCHES_CLIP,
  ATELIER_CRAFT_HANOK_DIORAMA_CLIP,
  ATELIER_CRAFT_INK_NIB_CLIP,
  ATELIER_CRAFT_MANUSCRIPT_ARCHIVE_CLIP,
  ATELIER_CRAFT_STORY_CORKBOARD_CLIP,
  ATELIER_TEAM_AUDIOTOON_CLIP,
  ATELIER_TEAM_BACKGROUND_CLIP,
  ATELIER_TEAM_DRAWING_CLIP,
  ATELIER_TEAM_DRAWING_VERTICAL_CLIP,
  ATELIER_TEAM_HANDOFF_CLIP,
  ATELIER_TEAM_MOBILE_CLIP,
  ATELIER_TEAM_MOBILE_VERTICAL_CLIP,
  ATELIER_TEAM_REVIEW_CLIP,
  ATELIER_TEAM_REVIEW_VERTICAL_CLIP,
  BRAND_AUTUMN_ROAD_CLIP,
  BRAND_BAMBOO_CLIP,
  BRAND_CITY_DAWN_CLIP,
  BRAND_DUNES_CLIP,
  BRAND_FOREST_LIGHT_CLIP,
  BRAND_MOUNTAIN_LAKE_CLIP,
  BRAND_NEON_ALLEY_CLIP,
  BRAND_OCEAN_CLIP,
  BRAND_PAPER_CRAFT_CLIP,
  BRAND_RIVER_ROCKS_CLIP,
  BRAND_SNOWFIELD_CLIP,
  BRAND_SQUARE_BLOOM_CLIP,
  BRAND_SQUARE_GEODE_CLIP,
  BRAND_SQUARE_HONEYCOMB_CLIP,
  BRAND_SQUARE_INKDROP_CLIP,
  BRAND_SQUARE_LAVA_CLIP,
  BRAND_SQUARE_TERRAZZO_CLIP,
  BRAND_SQUARE_WAVE_CLIP,
  BRAND_WATERFALL_CLIP,
  BRAND_WORKSHOP_CLIP,
  HOME_HERO_CLIFF_SEA_CLIP,
  HOME_HERO_DUSK_CLIP,
  HOME_HERO_FOG_CLIP,
  HOME_HERO_HARBOR_CLIP,
  HOME_HERO_MEADOW_CLIP,
  HOME_HERO_SPRING_CLIP,
  type BrandClip,
} from "./brand-clips";
import type { PromoVideoItem } from "./promo-video-library";

/** promo-video-library.ts의 LIBRARY_ONLY와 같은 값 — 순환 import를 피하려고 이 파일에 따로 둔다. */
const LIBRARY_ONLY = { ko: "자료실 보관", en: "Library only" } as const;

/** promo-video-library.ts의 brandLibraryItem과 같은 모양 — 분리한 항목만 여기서 만든다. 길이는 편마다 실측으로 받고, 품질 메모가 있으면 함께 받는다. */
const brandLibraryItem = (
  id: string,
  clip: BrandClip,
  durationLabel: string,
  ko: { readonly title: string; readonly body: string },
  en: { readonly title: string; readonly body: string },
  note?: { readonly ko: string; readonly en: string },
): PromoVideoItem => ({
  id,
  categoryId: "brand",
  src: clip.src,
  width: clip.width,
  height: clip.height,
  durationLabel,
  ko,
  en,
  usage: LIBRARY_ONLY,
  ...(note ? { note } : {}),
});

export const PROMO_VIDEO_BRAND_LIBRARY_ITEMS: readonly PromoVideoItem[] = [
  brandLibraryItem("brand-ocean", BRAND_OCEAN_CLIP, "0:14", {
    title: "바다 앞의 스튜디오",
    body: "파도 소리가 닿는 바다 앞 작업실을 그린 클립이에요.",
  }, {
    title: "Studio by the sea",
    body: "A studio by the sea, close enough to hear the waves.",
  }),
  brandLibraryItem("brand-home-hero-fog", HOME_HERO_FOG_CLIP, "0:14", {
    title: "안개의 파노라마",
    body: "안개가 창밖을 감싸는 스튜디오 파노라마예요. 낮·노을·밤·비·눈·새벽 파노라마와 한 세트로 보관해요.",
  }, {
    title: "Fog panorama",
    body: "A studio panorama wrapped in fog outside the window, kept as a set with the day, evening, night, rain, snow and dawn panoramas.",
  }),
  brandLibraryItem("brand-square-bloom", BRAND_SQUARE_BLOOM_CLIP, "0:14", {
    title: "정사각 꽃 스팅",
    body: "꽃이 피어나는 1:1 정사각 브랜드 스팅이에요. 정사각 스팅 세트와 함께 보관해요.",
  }, {
    title: "Square bloom sting",
    body: "A 1:1 square brand sting of a flower blooming — kept with the square sting set.",
  }),
  brandLibraryItem("brand-neon-alley", BRAND_NEON_ALLEY_CLIP, "0:14", {
    title: "네온 빛 골목",
    body: "네온 빛이 번지는 밤 골목의 풍경을 그린 클립이에요.",
  }, {
    title: "Neon-lit alley",
    body: "A night alley washed in neon light.",
  }),
  brandLibraryItem("brand-paper-craft", BRAND_PAPER_CRAFT_CLIP, "0:14", {
    title: "종이 모형 마을",
    body: "종이로 접어 만든 작은 마을 모형을 그린 클립이에요.",
  }, {
    title: "Paper-craft village",
    body: "A small village built as a folded-paper model.",
  }),
  brandLibraryItem("brand-home-hero-dusk", HOME_HERO_DUSK_CLIP, "0:14", {
    title: "해 질 녘의 파노라마",
    body: "해 지는 빛이 드는 스튜디오 파노라마예요. 낮·노을·밤·비·눈·새벽·안개 파노라마와 한 세트로 보관해요.",
  }, {
    title: "Dusk panorama",
    body: "A studio panorama in the light of the setting sun, kept as a set with the day, evening, night, rain, snow, dawn and fog panoramas.",
  }),
  brandLibraryItem("brand-square-inkdrop", BRAND_SQUARE_INKDROP_CLIP, "0:14", {
    title: "정사각 잉크 스팅",
    body: "물에 잉크 한 방울이 번지는 1:1 정사각 브랜드 스팅이에요. 정사각 스팅 세트와 함께 보관해요.",
  }, {
    title: "Square ink-drop sting",
    body: "A 1:1 square brand sting of a drop of ink blooming in water — kept with the square sting set.",
  }),
  brandLibraryItem("brand-forest-light", BRAND_FOREST_LIGHT_CLIP, "0:14", {
    title: "숲에 드는 빛",
    body: "숲 사이로 햇빛이 드는 풍경을 그린 클립이에요.",
  }, {
    title: "Light through the forest",
    body: "Sunlight falling through the trees in a forest.",
  }),
  brandLibraryItem("brand-city-dawn", BRAND_CITY_DAWN_CLIP, "0:14", {
    title: "새벽의 도시",
    body: "새벽빛이 번지는 도시의 풍경을 그린 클립이에요.",
  }, {
    title: "The city at dawn",
    body: "A city washed in early dawn light.",
  }),
  brandLibraryItem("brand-home-hero-spring", HOME_HERO_SPRING_CLIP, "0:14", {
    title: "봄의 파노라마",
    body: "봄빛이 드는 스튜디오 파노라마예요. 낮·노을·밤·비·눈·새벽·안개·황혼 파노라마와 한 세트로 보관해요.",
  }, {
    title: "Spring panorama",
    body: "A studio panorama in spring light, kept as a set with the day, evening, night, rain, snow, dawn, fog and dusk panoramas.",
  }),
  brandLibraryItem("brand-square-wave", BRAND_SQUARE_WAVE_CLIP, "0:14", {
    title: "정사각 파도 스팅",
    body: "파도가 밀려오는 1:1 정사각 브랜드 스팅이에요. 정사각 스팅 세트와 함께 보관해요.",
  }, {
    title: "Square wave sting",
    body: "A 1:1 square brand sting of a wave rolling in — kept with the square sting set.",
  }),
  brandLibraryItem("brand-mountain-lake", BRAND_MOUNTAIN_LAKE_CLIP, "0:14", {
    title: "산과 호수",
    body: "산자락 아래 호수가 펼쳐지는 풍경을 그린 클립이에요.",
  }, {
    title: "Mountain lake",
    body: "A lake spread out at the foot of the mountains.",
  }),
  brandLibraryItem("brand-workshop", BRAND_WORKSHOP_CLIP, "0:14", {
    title: "작업 공방",
    body: "도구가 놓인 작업 공방의 풍경을 그린 클립이에요.",
  }, {
    title: "The workshop",
    body: "A workshop with its tools laid out.",
  }),
  brandLibraryItem("brand-square-honeycomb", BRAND_SQUARE_HONEYCOMB_CLIP, "0:14", {
    title: "정사각 벌집 스팅",
    body: "벌집 무늬가 빛나는 1:1 정사각 브랜드 스팅이에요. 정사각 스팅 세트와 함께 보관해요.",
  }, {
    title: "Square honeycomb sting",
    body: "A 1:1 square brand sting of a glowing honeycomb pattern — kept with the square sting set.",
  }),
  brandLibraryItem("brand-river-rocks", BRAND_RIVER_ROCKS_CLIP, "0:14", {
    title: "강가의 바위",
    body: "강물이 바위 사이를 흐르는 풍경을 그린 클립이에요.",
  }, {
    title: "Rocks by the river",
    body: "A river running between the rocks.",
  }),
  brandLibraryItem("brand-snowfield", BRAND_SNOWFIELD_CLIP, "0:14", {
    title: "눈 덮인 들판",
    body: "눈이 소복이 쌓인 들판의 풍경을 그린 클립이에요.",
  }, {
    title: "Snowfield",
    body: "A field lying quiet under a blanket of snow.",
  }),
  brandLibraryItem("brand-home-hero-harbor", HOME_HERO_HARBOR_CLIP, "0:14", {
    title: "항구의 파노라마",
    body: "항구가 내려다보이는 스튜디오 파노라마예요. 낮·노을·밤·비·눈·새벽·안개·황혼·봄 파노라마와 한 세트로 보관해요.",
  }, {
    title: "Harbor panorama",
    body: "A studio panorama looking out over a harbor, kept as a set with the day, evening, night, rain, snow, dawn, fog, dusk and spring panoramas.",
  }),
  brandLibraryItem("brand-square-terrazzo", BRAND_SQUARE_TERRAZZO_CLIP, "0:14", {
    title: "정사각 테라조 스팅",
    body: "테라조 무늬가 번지는 1:1 정사각 브랜드 스팅이에요. 정사각 스팅 세트와 함께 보관해요.",
  }, {
    title: "Square terrazzo sting",
    body: "A 1:1 square brand sting of a terrazzo pattern spreading — kept with the square sting set.",
  }),
  brandLibraryItem("brand-autumn-road", BRAND_AUTUMN_ROAD_CLIP, "0:14", {
    title: "가을 길",
    body: "단풍이 물든 가을 길을 그린 클립이에요.",
  }, {
    title: "Autumn road",
    body: "A road lined with autumn colors.",
  }),
  brandLibraryItem("brand-dunes", BRAND_DUNES_CLIP, "0:14", {
    title: "모래 언덕",
    body: "바람결이 남은 모래 언덕을 그린 클립이에요.",
  }, {
    title: "Dunes",
    body: "Sand dunes with the marks of the wind.",
  }),
  brandLibraryItem("brand-home-hero-meadow", HOME_HERO_MEADOW_CLIP, "0:14", {
    title: "초원의 파노라마",
    body: "초원이 펼쳐지는 스튜디오 파노라마예요. 낮·노을·밤·비·눈·새벽·안개·황혼·봄·항구 파노라마와 한 세트로 보관해요.",
  }, {
    title: "Meadow panorama",
    body: "A studio panorama looking out over a meadow, kept as a set with the day, evening, night, rain, snow, dawn, fog, dusk, spring and harbor panoramas.",
  }),
  brandLibraryItem("brand-square-lava", BRAND_SQUARE_LAVA_CLIP, "0:14", {
    title: "정사각 용암 스팅",
    body: "용암이 흐르는 1:1 정사각 브랜드 스팅이에요. 정사각 스팅 세트와 함께 보관해요.",
  }, {
    title: "Square lava sting",
    body: "A 1:1 square brand sting of lava flowing — kept with the square sting set.",
  }),
  brandLibraryItem("brand-waterfall", BRAND_WATERFALL_CLIP, "0:14", {
    title: "폭포",
    body: "물줄기가 떨어지는 폭포의 풍경을 그린 클립이에요.",
  }, {
    title: "Waterfall",
    body: "A waterfall with its stream plunging down.",
  }),
  brandLibraryItem("brand-bamboo", BRAND_BAMBOO_CLIP, "0:14", {
    title: "대나무숲",
    body: "바람에 흔들리는 대나무숲을 그린 클립이에요.",
  }, {
    title: "Bamboo grove",
    body: "A bamboo grove swaying in the wind.",
  }),
  brandLibraryItem("brand-home-hero-cliff-sea", HOME_HERO_CLIFF_SEA_CLIP, "0:14", {
    title: "절벽 바다의 파노라마",
    body: "절벽과 바다가 내려다보이는 스튜디오 파노라마예요. 낮·노을·밤·비·눈·새벽·안개·황혼·봄·항구·초원 파노라마와 한 세트로 보관해요.",
  }, {
    title: "Cliff-sea panorama",
    body: "A studio panorama looking out over a cliff and the sea, kept as a set with the day, evening, night, rain, snow, dawn, fog, dusk, spring, harbor and meadow panoramas.",
  }),
  brandLibraryItem("brand-square-geode", BRAND_SQUARE_GEODE_CLIP, "0:14", {
    title: "정사각 수정 스팅",
    body: "수정 결정이 빛나는 1:1 정사각 브랜드 스팅이에요. 정사각 스팅 세트와 함께 보관해요.",
  }, {
    title: "Square geode sting",
    body: "A 1:1 square brand sting of a crystal geode catching the light — kept with the square sting set.",
  }),
  brandLibraryItem("atelier-team-01-drawing", ATELIER_TEAM_DRAWING_CLIP, "0:08", {
    title: "아틀리에 팀 · 작화 공간",
    body: "창가 자연광 아래 펜 디스플레이에서 코트 깃 잉크 선 한 획을 긋는 8초 단일숏 개념 영상이에요.",
  }, {
    title: "Atelier team · Drawing workspace",
    body: "An 8-second single-shot concept clip of an artist drawing one crisp ink collar line on a pen display in morning daylight.",
  }),
  brandLibraryItem("atelier-team-01-drawing-vertical", ATELIER_TEAM_DRAWING_VERTICAL_CLIP, "0:08", {
    title: "아틀리에 팀 · 작화 공간 (세로 9:16)",
    body: "작화 공간 8초 원본에서 중앙 안전영역을 검수해 잘라낸 9:16 세로 파생 클립이에요.",
  }, {
    title: "Atelier team · Drawing workspace (9:16 vertical)",
    body: "A center-safe 9:16 vertical derivative verified from the 8-second drawing workspace master.",
  }),
  brandLibraryItem("atelier-team-02-review", ATELIER_TEAM_REVIEW_CLIP, "0:08", {
    title: "아틀리에 팀 · 컷 검토",
    body: "두 팀원이 모니터 앞 오크 포인터로 수정할 컷 위치를 짚으며 검토하는 8초 개념 영상이에요.",
  }, {
    title: "Atelier team · Panel review",
    body: "An 8-second concept clip of two teammates reviewing stacked ink panels with a wooden pointer.",
  }),
  brandLibraryItem("atelier-team-02-review-vertical", ATELIER_TEAM_REVIEW_VERTICAL_CLIP, "0:08", {
    title: "아틀리에 팀 · 컷 검토 (세로 9:16)",
    body: "컷 검토 8초 원본의 중앙 9:16 안전영역을 검수해 만든 세로 파생 클립이에요.",
  }, {
    title: "Atelier team · Panel review (9:16 vertical)",
    body: "A center-safe 9:16 vertical derivative verified from the 8-second panel review master.",
  }),
  brandLibraryItem("atelier-team-03-handoff", ATELIER_TEAM_HANDOFF_CLIP, "0:08", {
    title: "아틀리에 팀 · 승인 인계",
    body: "승인 보드 아래 오크 테이블에서 크림색 원고 인계 폴더를 다음 담당자에게 밀어 넘기는 8초 영상이에요.",
  }, {
    title: "Atelier team · Approval handoff",
    body: "An 8-second concept clip of sliding an approved cream manuscript folio across a pine-green desk pad.",
  }),
  brandLibraryItem("atelier-team-04-background", ATELIER_TEAM_BACKGROUND_CLIP, "0:08", {
    title: "아틀리에 팀 · 배경 제작",
    body: "정면 모니터의 2점 투시 목조 서점 거리 선화를 보며 컨트롤 다이얼을 미세 조정하는 8초 영상이에요.",
  }, {
    title: "Atelier team · Background production",
    body: "An 8-second concept clip of adjusting a desk rotary dial before a two-point perspective ink street scene.",
  }),
  brandLibraryItem("atelier-team-05-audiotoon", ATELIER_TEAM_AUDIOTOON_CLIP, "0:08", {
    title: "아틀리에 팀 · 오디오툰 편집",
    body: "오크·소나무 헤드폰을 쓰고 단일 페이더로 무문자 파형 타이밍을 맞추는 8초 개념 영상이에요.",
  }, {
    title: "Atelier team · Audiotoon editing",
    body: "An 8-second concept clip of nudging a single desktop fader beside a clean pine-green audio waveform timeline.",
  }),
  brandLibraryItem("atelier-team-06-mobile", ATELIER_TEAM_MOBILE_CLIP, "0:08", {
    title: "아틀리에 팀 · 모바일 확인",
    body: "창가 자연광 아래 스마트폰에서 세로 웹툰 컷을 최종 확인하고 승인 버튼을 누르는 8초 영상이에요.",
  }, {
    title: "Atelier team · Mobile check",
    body: "An 8-second concept clip of reviewing a vertical webtoon cut and tapping confirm on a smartphone by the window.",
  }),
  brandLibraryItem("atelier-team-06-mobile-vertical", ATELIER_TEAM_MOBILE_VERTICAL_CLIP, "0:08", {
    title: "아틀리에 팀 · 모바일 확인 (세로 9:16)",
    body: "모바일 확인 8초 원본에서 얼굴·양손·화면을 온전히 유지해 잘라낸 9:16 세로 파생 클립이에요.",
  }, {
    title: "Atelier team · Mobile check (9:16 vertical)",
    body: "A verified 9:16 vertical derivative keeping face, hands, and mobile screen cleanly framed.",
  }),
  brandLibraryItem("atelier-craft-01-ink-nib", ATELIER_CRAFT_INK_NIB_CLIP, "0:15", {
    title: "공방 시그니처 · 잉크 펜촉과 크림 원고지",
    body: "오전 창가 빛이 황동 펜촉과 흑색 잉크병, 보태니컬 잉크 선화 위로 흐르는 15초 매크로 클립이에요.",
  }, {
    title: "Atelier craft · Brass nib and cream bristol",
    body: "A 15-second macro clip of morning window light moving across a brass dip nib, inkwell, and botanical ink linework.",
  }),
  brandLibraryItem("atelier-craft-02-story-corkboard", ATELIER_CRAFT_STORY_CORKBOARD_CLIP, "0:15", {
    title: "공방 시그니처 · 스토리보드 코르크보드",
    body: "소나무 그린 실로 연결된 무문자 콘티 썸네일 카드 위로 오후 햇살이 스치는 15초 클립이에요.",
  }, {
    title: "Atelier craft · Storyboard pinboard",
    body: "A 15-second clip of sunlit ink storyboard thumbnails linked with pine-green thread on an oak pinboard.",
  }),
  brandLibraryItem("atelier-craft-03-hanok-diorama", ATELIER_CRAFT_HANOK_DIORAMA_CLIP, "0:15", {
    title: "공방 시그니처 · 한옥 골목 목조 미니어처",
    body: "오크 작업대 위 수공예 한옥 목조 모형의 처마와 마당 그림자를 천천히 도는 15초 클립이에요.",
  }, {
    title: "Atelier craft · Hanok architectural diorama",
    body: "A 15-second clip gliding past a handcrafted basswood Korean hanok courtyard scale model in afternoon light.",
  }),
  brandLibraryItem("atelier-craft-04-character-maquette", ATELIER_CRAFT_CHARACTER_MAQUETTE_CLIP, "0:15", {
    title: "공방 시그니처 · 조형 마케트와 목조 인체 모형",
    body: "나무 턴테이블 위 무광 석고 흉상과 오크 관절 모형에 북향 자연광이 맴도는 15초 클립이에요.",
  }, {
    title: "Atelier craft · Sculptor maquette and oak figure",
    body: "A 15-second clip arcing gently around a matte plaster bust and articulated oak artist figure on a wooden turntable.",
  }),
  brandLibraryItem("atelier-craft-05-color-swatches", ATELIER_CRAFT_COLOR_SWATCHES_CLIP, "0:15", {
    title: "공방 시그니처 · 보태니컬 컬러 스와치",
    body: "크림·오크·테라코타·소나무 그린 종이 견본과 도자기 팔레트 위로 아침 빛이 비치는 15초 클립이에요.",
  }, {
    title: "Atelier craft · Botanical color swatches",
    body: "A 15-second clip drifting over matte cream, oak, terracotta, and pine-green paper swatches beside a porcelain mixing dish.",
  }),
  brandLibraryItem("atelier-craft-06-manuscript-archive", ATELIER_CRAFT_MANUSCRIPT_ARCHIVE_CLIP, "0:15", {
    title: "공방 시그니처 · 리넨 원고 보관 서가",
    body: "오후 햇살이 드리운 오크 서가의 크림·소나무 리넨 원고 보관함을 따라 오르는 15초 클립이에요.",
  }, {
    title: "Atelier craft · Linen manuscript archive",
    body: "A 15-second clip gliding upward along a sunlit oak shelf of cream and pine-green linen manuscript archival boxes.",
  }),
];
