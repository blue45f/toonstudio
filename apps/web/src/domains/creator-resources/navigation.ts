export const RESOURCE_PAGES = [
  { path: "/research", title: "리서치 데스크", description: "하나의 질문에서 자료 탐색, 출처 점검, 기획 진행도, 제작 전환까지 관리하세요." },
  { path: "/research/open-creation", title: "무료 창작 재료실", description: "공개 자료와 저장 보드를 6종의 편집 가능한 제작 초안으로 연결하세요." },
  { path: "/research/packs", title: "오픈 콘텐츠 제작실", description: "무료 공개 자료와 출처를 묶어 콘티·설정집·비교 노트를 만드세요." },
  { path: "/now", title: "오늘의 영감", description: "매일 하나의 사물·공간·빛·소리와 5컷 미션으로 창작을 시작하세요." },
  { path: "/opportunities", title: "작가 기회센터", description: "지원사업을 찾아 저장하고 접수 준비를 시작하세요." },
  { path: "/ecosystem", title: "창작자 생태계", description: "교육, IP 협업, 팬덤, 만화 소장·도서관 정보를 한 흐름으로 연결하세요." },
  { path: "/research/assets", title: "창작 레퍼런스", description: "복식·소품·공간 자료를 권리·시대·재료 정보와 함께 탐색하고 비교하세요." },
  { path: "/research/catalog", title: "작품 리서치 랩", description: "수집된 작품의 장르·소재·플랫폼을 비교하고 나만의 기획 노트로 연결하세요." },
  { path: "/research/books", title: "글로벌 판본 탐색", description: "Open Library·Google Books·openBD에서 작품명·작가·ISBN으로 판본을 조사하세요." },
  { path: "/research/3d-assets", title: "무료 3D 재료실", description: "Poly Haven의 CC0 3D 모델·HDRI·텍스처를 찾아 출처와 함께 저장하세요." },
  { path: "/research/material-assets", title: "CC0 PBR·3D 소재", description: "ambientCG 재질·HDRI·데칼·3D 모델·지형을 검색하세요." },
  { path: "/research/open-data", title: "공개 데이터 창작실", description: "국내외 공식 Open API를 장면·고증·대사·생물·음악 자료로 연결하세요." },
  { path: "/research/space-assets", title: "NASA 우주·과학 자료", description: "행성·우주선·과학 이미지를 레퍼런스 전용으로 저장하세요." },
  { path: "/research/vam", title: "V&A 패션·디자인", description: "복식·직물·가구·장식미술을 작품별 권리와 함께 살펴보세요." },
  { path: "/research/rijksmuseum", title: "Rijksmuseum 고증", description: "회화·복식·장식의 제작자·시대·권리 근거를 확인하세요." },
  { path: "/research/fonts", title: "Google Fonts 매처", description: "한글 지원·장르·굵기를 검색하고 실제 문구로 비교하세요." },
  { path: "/learn/recipes", title: "웹툰 제작 레시피", description: "작은 실험으로 연출의 차이를 확인하세요." },
  { path: "/story-lab", title: "스토리 연구실", description: "인물의 욕망과 갈등에서 첫 화를 설계하세요." },
  { path: "/publishing", title: "연재·출판 준비실", description: "원고, 권리, 소개 자료의 준비 상태를 점검하세요." },
  { path: "/about/data", title: "데이터 출처", description: "데이터 제공처, 연결 범위, 상업 이용 검토 상태를 확인하세요." },
  { path: "/about/crawler", title: "수집 정책", description: "공식 API·공개 웹 메타데이터의 수집 원칙과 중지 요청 방법을 확인하세요." },
];
export const RESOURCE_PAGE_TITLES: Record<string, string> = Object.fromEntries(RESOURCE_PAGES.map((page) => [page.path, page.title]));

export type ResourceMenuGroupId = "materials" | "references" | "stories" | "planning" | "data";

export interface ResourceMenuGroup {
  readonly id: ResourceMenuGroupId;
  readonly title: readonly [ko: string, en: string];
  readonly paths: readonly string[];
}

/**
 * 리서치 메뉴 묶음 — 20개 목적지를 같은 무게의 칩 벽 대신 목적별 5묶음으로 나눈다.
 * 모든 목적지(`RESOURCE_PAGES`의 데스크 제외)는 정확히 한 묶음에 속한다(테스트로 고정).
 */
export const RESOURCE_MENU_GROUPS: readonly ResourceMenuGroup[] = [
  { id: "materials", title: ["재료·3D", "Materials & 3D"], paths: ["/research/open-creation", "/research/packs", "/research/3d-assets", "/research/material-assets", "/research/fonts"] },
  { id: "references", title: ["레퍼런스·고증", "References"], paths: ["/research/assets", "/research/open-data", "/research/space-assets", "/research/vam", "/research/rijksmuseum"] },
  { id: "stories", title: ["작품·스토리 연구", "Story research"], paths: ["/research/catalog", "/research/books", "/now", "/story-lab", "/learn/recipes"] },
  { id: "planning", title: ["기획·출판", "Planning & publishing"], paths: ["/opportunities", "/ecosystem", "/publishing"] },
  { id: "data", title: ["데이터·정책", "Data & policy"], paths: ["/about/data", "/about/crawler"] },
];

/** 묶음에 속한 목적지를 메뉴 표시 순서대로 돌려준다. */
export function resourceMenuGroupPages(group: ResourceMenuGroup): (typeof RESOURCE_PAGES)[number][] {
  return group.paths
    .map((path) => RESOURCE_PAGES.find((page) => page.path === path))
    .filter((page): page is (typeof RESOURCE_PAGES)[number] => page !== undefined);
}
export const RESOURCE_BUTTON = "fx-press inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-3.5 py-2 text-sm font-medium text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-raised disabled:text-(--color-disabled-fg)";
export const RESOURCE_INPUT = "min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
