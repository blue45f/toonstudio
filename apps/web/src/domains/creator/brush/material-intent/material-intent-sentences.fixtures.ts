import type { MaterialCueAxis, MaterialIntentPlan, MaterialLensId, MaterialLensProvider } from "./material-intent-plan";

interface SentenceCase {
  readonly input: string;
  /** 고른 렌즈(점수순). 정확히 일치해야 한다. */
  readonly lenses: readonly MaterialLensId[];
  /** 제공처별로 실제 보내는 검색어 중 확인할 것 */
  readonly queries?: Readonly<Partial<Record<MaterialLensProvider, string>>>;
  readonly unresolved?: readonly string[];
  readonly passthrough?: readonly string[];
  readonly conflicts?: readonly MaterialCueAxis[];
  readonly status?: MaterialIntentPlan["status"];
}

/**
 * 한국어 문장 케이스. 기대값은 규칙(단서 사전·점수·검색어 조합)이 낸 결과를 사람이 읽고 타당한지 확인해 고정한 것이다.
 * 규칙을 바꾸면 이 표가 먼저 깨지므로, 바뀐 렌즈·검색어가 의도인지 검토한 뒤 갱신한다.
 */
export const SENTENCE_CASES: readonly SentenceCase[] = [
  // ── 대표 문장 ──────────────────────────────────────────────────────────
  { input: "비 오는 골목 야경", lenses: ["3d-material", "weather-light"], queries: { polyhaven: "alley night" } },
  { input: "조선시대 한복 입은 인물 포즈", lenses: ["reference-art"], queries: { met: "Joseon Korean costume pose", vam: "Joseon Korean costume pose" } },
  {
    input: "1980년대 서울 시장 사진",
    lenses: ["photo-archive", "korean-place"],
    queries: { internetarchive: "1980s Seoul market photograph", wikimedia: "서울", kheritage: "서울", tourapi: "서울 시장", korean: "시장" },
  },
  // ── 소재 탐색 예시(material-search-ux) ────────────────────────────────
  { input: "벚꽃 배경", lenses: ["market-resource", "3d-material"], queries: { polyhaven: "cherry blossom" } },
  { input: "한복 캐릭터", lenses: ["reference-art"], queries: { aic: "Korean costume figure" } },
  { input: "나무 질감", lenses: ["3d-material"], queries: { polyhaven: "wood", ambientcg: "wood" } },
  { input: "골목 야경", lenses: ["3d-material", "weather-light", "market-resource"], queries: { ambientcg: "alley night" } },
  { input: "낡은 벽돌", lenses: ["3d-material"], queries: { polyhaven: "worn brick" } },
  { input: "숲속 빛", lenses: ["weather-light", "3d-material"], queries: { polyhaven: "forest light" } },
  // ── 폰트·마켓·내 라이브러리 ───────────────────────────────────────────
  { input: "손글씨 폰트", lenses: ["font"], queries: { googlefonts: "korean handwriting" } },
  { input: "명조체 폰트", lenses: ["font"], queries: { googlefonts: "korean serif" } },
  { input: "저작권 걱정 없는 학교 배경", lenses: ["market-resource", "3d-material"], queries: { polyhaven: "school" } },
  { input: "템플릿 브러시", lenses: ["market-resource"], conflicts: ["market-kind"] },
  { input: "G펜 브러시 CC0", lenses: ["market-resource"] },
  { input: "소품 의자", lenses: ["market-resource", "3d-material", "reference-art"], queries: { polyhaven: "chair", met: "chair" } },
  { input: "3D 소품", lenses: ["market-resource"] },
  { input: "내가 저장한 고양이 3D 모델", lenses: ["my-library", "3d-material", "creature", "market-resource"], queries: { polyhaven: "cat", gbif: "고양이" } },
  // ── 상충 단서 ─────────────────────────────────────────────────────────
  { input: "맑은 날 비 오는 골목", lenses: ["3d-material", "weather-light", "market-resource"], conflicts: ["weather"] },
  { input: "여름 눈 오는 거리", lenses: ["3d-material", "weather-light", "market-resource"], conflicts: ["season"] },
  { input: "밤 낮 골목", lenses: ["3d-material", "weather-light"], conflicts: ["time"] },
  { input: "비상업 CC0 팔레트", lenses: ["market-resource"], conflicts: ["license"] },
  { input: "조선시대 1980년대 시장", lenses: ["photo-archive", "3d-material", "market-resource"], conflicts: ["era"] },
  // ── 날씨·장소·시대 ────────────────────────────────────────────────────
  { input: "서울 비 오는 밤", lenses: ["weather-light", "3d-material", "korean-place", "photo-archive"], queries: { metweather: "서울", polyhaven: "rain night" } },
  { input: "20세기 초 서울 거리", lenses: ["photo-archive", "3d-material", "korean-place"], queries: { internetarchive: "early 20th century Seoul street" } },
  { input: "경복궁 야경", lenses: ["korean-place", "3d-material", "weather-light"], queries: { kheritage: "경복궁", tourapi: "경복궁" } },
  { input: "한옥 마을 눈 오는 겨울 밤", lenses: ["3d-material", "weather-light", "korean-place"], queries: { tourapi: "한옥 마을", kheritage: "한옥" } },
  { input: "1920년대 기차역", lenses: ["photo-archive", "3d-material", "market-resource"], queries: { internetarchive: "1920s train station" } },
  { input: "80년대 서울", lenses: ["photo-archive", "korean-place"], queries: { internetarchive: "1980s Seoul" } },
  { input: "19세기 런던 거리", lenses: ["photo-archive", "3d-material", "reference-art"], queries: { internetarchive: "19th century London street", wikimedia: "런던" } },
  { input: "조선 말 한복", lenses: ["reference-art"], queries: { met: "late Joseon Korean costume" } },
  { input: "도쿄 야경 사진", lenses: ["photo-archive"], queries: { internetarchive: "Tokyo night photograph", wikimedia: "도쿄" } },
  { input: "한강 노을", lenses: ["korean-place", "3d-material", "photo-archive", "weather-light"], queries: { kheritage: "한강" } },
  { input: "중세 갑옷", lenses: ["reference-art", "3d-material"], queries: { met: "medieval armor" } },
  { input: "고양이 사진 흑백", lenses: ["photo-archive"], queries: { internetarchive: "cat black and white photograph" } },
  // ── 생물 ──────────────────────────────────────────────────────────────
  { input: "여우", lenses: ["creature"], queries: { gbif: "여우" } },
  { input: "올빼미", lenses: ["creature"], queries: { gbif: "owl" } },
  // ── 공간·자연 ─────────────────────────────────────────────────────────
  { input: "가을 단풍 숲", lenses: ["3d-material"], queries: { polyhaven: "autumn leaves forest" } },
  { input: "해질녘 바다", lenses: ["3d-material", "weather-light"], queries: { polyhaven: "sunset sea" } },
  { input: "교실 창가 햇살", lenses: ["3d-material", "market-resource", "weather-light"], queries: { polyhaven: "classroom window side" } },
  { input: "학교 복도", lenses: ["3d-material", "market-resource"], queries: { polyhaven: "school hallway" } },
  { input: "카페 인테리어", lenses: ["3d-material", "market-resource"], queries: { polyhaven: "cafe interior" } },
  // ── 일상 어휘 · 나무=목재 규칙 ────────────────────────────────────────
  { input: "나무 의자", lenses: ["3d-material", "market-resource"], queries: { polyhaven: "wood chair" } },
  { input: "나무 아래 의자", lenses: ["3d-material", "reference-art", "market-resource"], queries: { polyhaven: "tree chair" } },
  { input: "카페 내부", lenses: ["3d-material", "market-resource"], queries: { polyhaven: "cafe interior" } },
  { input: "앉아 있는 인물 옆모습", lenses: ["reference-art", "market-resource"], queries: { met: "sitting figure profile" } },
  {
    input: "부산 해운대 여름 해변 사진",
    lenses: ["photo-archive", "korean-place", "3d-material"],
    queries: { internetarchive: "Busan Haeundae summer photograph", kheritage: "부산", polyhaven: "summer beach" },
  },
  {
    input: "일제강점기 경성 거리 흑백 사진",
    lenses: ["photo-archive", "korean-place"],
    queries: { internetarchive: "Korea under Japanese rule Gyeongseong street black and white photograph", kheritage: "경성" },
  },
  { input: "귀여운 손글씨 말풍선 폰트", lenses: ["font"], queries: { googlefonts: "korean handwriting" }, unresolved: ["말풍선"] },
  // ── 영어 혼용 ─────────────────────────────────────────────────────────
  { input: "rainy alley at night", lenses: ["3d-material", "weather-light"], queries: { polyhaven: "alley night" } },
  { input: "kabuto armor", lenses: ["reference-art", "3d-material"], queries: { met: "kabuto armor" }, passthrough: ["kabuto"] },
  { input: "Nujabes 같은 분위기", lenses: ["reference-art"], queries: { met: "Nujabes" }, passthrough: ["Nujabes"], status: "fallback" },
  // ── 미지원 단어 보존 ──────────────────────────────────────────────────
  { input: "스산한 폐건물", lenses: ["3d-material", "market-resource"], queries: { polyhaven: "스산한 abandoned building" }, unresolved: ["스산한"] },
  { input: "20년대 서울", lenses: ["korean-place", "photo-archive"], queries: { internetarchive: "20년대 Seoul" }, unresolved: ["20년대"] },
  // ── 중복 · 띄어쓰기 ──────────────────────────────────────────────────
  { input: "비 비 비 골목 골목", lenses: ["3d-material", "weather-light", "market-resource"], queries: { polyhaven: "rain alley" } },
  { input: "비오는골목야경", lenses: ["3d-material", "weather-light"], queries: { polyhaven: "alley night" } },
  { input: "  비   오는   골목  ", lenses: ["3d-material", "weather-light", "market-resource"], queries: { polyhaven: "rain alley" } },
  // ── 한 낱말 ──────────────────────────────────────────────────────────
  { input: "비", lenses: ["weather-light", "3d-material"], queries: { polyhaven: "rain" } },
  { input: "눈", lenses: ["weather-light", "3d-material"], queries: { polyhaven: "snow" } },
];
