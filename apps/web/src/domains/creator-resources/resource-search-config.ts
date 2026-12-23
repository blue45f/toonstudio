// ContentPacksPage·research-query-translation과 같은 상대 경로 import —
// 이 브랜치의 core를 그대로 바인딩하기 위한 기존 도메인 관례다.
import { resolveGbifSpeciesAlias } from "@toonstudio/contracts/reference-query-language";

import type { ResourceProvider } from "@/shared/lib/creator-resources";

export type ResourceSearchProvider = Extract<ResourceProvider, "met" | "kakao" | "bizinfo" | "polyhaven" | "ambientcg" | "nasa" | "vam" | "rijksmuseum" | "googlefonts" | "gbif" | "musicbrainz" | "internetarchive" | "metweather" | "kheritage" | "neis" | "tourapi" | "korean" | "smithsonian" | "wikimedia" | "europeana" | "dpla">;
export interface ResourceFeaturedCuration {
  /** 대표 자료를 불러올 실제 검색어. 제공처 검색 API에 그대로 보내고, 타일 클릭 시 같은 검색을 실행한다. */
  query: string;
  /** art = 이미지 타일(사진·표지 등 실물이 있는 제공처), font = 글꼴 자체를 렌더하는 미리보기 타일. */
  kind: "art" | "font";
}
export interface ResourceSearchConfig {
  /** 쪽 제목. 10자 이하. */
  title: string;
  titleEn: string;
  intro: string;
  hint: string;
  url: string;
  examples: string[];
  /**
   * 검색 전 큐레이션 타일 정의. 실데이터(이미지·글꼴)를 검색으로 확인할 수 있는 제공처만 둔다.
   * 이미지가 없는 제공처(음악 메타데이터·날씨·학교·사전·조회 신호·지원사업)는 시안 지시대로
   * 아트 타일을 강제하지 않고 비워 둔다 — 그 페이지들은 정직한 빈 상태 구성이 대체한다.
   */
  featured?: ResourceFeaturedCuration;
}
export const RESOURCE_SEARCH_CONFIG: Record<ResourceSearchProvider, ResourceSearchConfig> = {
  met: { title: "창작 레퍼런스", titleEn: "References", intro: "복식·장식·가구·미술 자료를 찾아 출처와 함께 저장하세요. 공개 이용이 확인된 Met 자료만 미리보기를 제공해요.", hint: "예: armor, costume, furniture, Korea", url: "https://www.metmuseum.org/art/collection", examples: ["armor", "costume", "furniture", "Korea"], featured: { query: "armor", kind: "art" }  },
  kakao: { title: "만화책·작법서", titleEn: "Comics & craft", intro: "만화 단행본, 작법서와 참고 도서를 검색하세요. 작품과 판본의 관계는 원출처에서 확인하며 자동으로 동일 작품으로 합치지 않아요.", hint: "예: 만화 작법, 웹툰, 스토리", url: "https://search.daum.net/search?w=book&q=%EB%A7%8C%ED%99%94", examples: ["만화 작법", "웹툰", "스토리"], featured: { query: "만화 작법", kind: "art" }  },
  bizinfo: { title: "작가 기회", titleEn: "Opportunities", intro: "기업마당 최근 최대 100건에서 지원사업을 찾아요. 모든 공모전을 포함하지 않으며, 개인 작가와 사업자의 신청 자격은 공고 원문을 확인해야 해요.", hint: "예: 웹툰, 만화, 콘텐츠", url: "https://www.bizinfo.go.kr/", examples: ["웹툰", "만화", "콘텐츠"] },
  // polyhaven은 featured를 두지 않는다 — 검색 전 구성이 단일 대표 타일이 아니라
  // 종류별 카테고리 행(PolyHavenCategoryGuide, S4-03)이라 페이지가 직접 구성한다.
  polyhaven: { title: "무료 3D", titleEn: "Free 3D", intro: "Poly Haven의 CC0 3D 모델·HDRI·텍스처를 검색해 배경과 소품 제작 자료로 저장하세요. 미리보기와 메타데이터만 불러오며 실제 파일 포맷·크기·의존성은 원문에서 확인해요.", hint: "예: chair, architecture, forest, concrete", url: "https://polyhaven.com/", examples: ["chair", "architecture", "forest", "concrete"] },
  ambientcg: { title: "재질·3D 소재", titleEn: "Materials", intro: "ambientCG API v3에서 PBR 재질·HDRI·데칼·3D 모델·지형을 찾아 출처와 함께 저장하세요. 검색 결과는 CC0지만 실제 다운로드 형식과 텍스처 구성을 원문에서 확인해요.", hint: "예: wood, brick, fabric, terrain", url: "https://ambientcg.com/", examples: ["wood", "brick", "fabric", "terrain"], featured: { query: "wood", kind: "art" }  },
  nasa: { title: "우주 자료", titleEn: "Space", intro: "NASA Images에서 행성·우주선·과학·지구 관측 이미지를 찾아 레퍼런스 보드에 저장하세요. 미리보기는 참고용이며 표장·인물·제3자 권리는 원문 정책을 확인해요.", hint: "예: moon, Mars, nebula, spacecraft", url: "https://images.nasa.gov/", examples: ["moon", "Mars", "nebula", "spacecraft"], featured: { query: "nebula", kind: "art" }  },
  vam: { title: "패션·디자인", titleEn: "Fashion & design", intro: "V&A 소장품에서 복식·직물·가구·장식미술·무대 디자인을 탐색해요. 작품별 이미지 조건이 다르므로 레퍼런스 저장만 허용하고 직접 가져오기는 차단해요.", hint: "예: armor, costume, textile, furniture", url: "https://collections.vam.ac.uk/", examples: ["armor", "costume", "textile", "furniture"], featured: { query: "textile", kind: "art" }  },
  googlefonts: { title: "글꼴 찾기", titleEn: "Find a font", intro: "폰트 가족·장르·굵기·한글 지원 범위를 검색하고 실제 글꼴로 대사와 타이틀 문구를 미리보세요. 상세 페이지의 개별 라이선스를 확인한 뒤 작품과 배포본에 포함하세요.", hint: "예: 한글 고딕, 손글씨, Noto, display", url: "https://fonts.google.com/", examples: ["한글 고딕", "한글 명조", "손글씨", "display"], featured: { query: "한글 고딕", kind: "font" }  },
  rijksmuseum: { title: "명화 고증", titleEn: "Masterpieces", intro: "릭스미술관의 제목 검색과 소장품 상세 정보를 연결해 회화·복식·장식·제작자·시대 정보를 찾아요. 레코드별 권리 표시와 원문을 최종 기준으로 사용해요.", hint: "예: armor, costume, interior, portrait", url: "https://www.rijksmuseum.nl/en/collection", examples: ["armor", "costume", "interior", "portrait"], featured: { query: "portrait", kind: "art" }  },
  gbif: { title: "생물·크리처", titleEn: "Creatures", intro: "GBIF에서 분류군을 확인한 뒤 이미지가 등록된 관찰 기록의 종·지역·시기·권리 메타데이터를 찾아요. 미디어 권리가 제공처마다 달라 원본 이미지는 직접 가져오지 않아요.", hint: "예: 여우, 호랑이, Vulpes vulpes, Ginkgo biloba", url: "https://www.gbif.org/", examples: ["여우", "호랑이", "Vulpes vulpes", "Ginkgo biloba"], featured: { query: "Vulpes vulpes", kind: "art" }  },
  musicbrainz: { title: "음악가 찾기", titleEn: "Musicians", intro: "MusicBrainz에서 음악가·그룹의 국가·활동 기간·동명이인 정보를 찾아 BGM 레퍼런스 보드에 저장하세요. 음원 파일이나 음악 사용 허가를 제공하는 기능은 아니에요.", hint: "예: Nujabes, Joe Hisaishi, BTS, Yoko Kanno", url: "https://musicbrainz.org/", examples: ["Nujabes", "Joe Hisaishi", "BTS", "Yoko Kanno"] },
  internetarchive: { title: "옛 자료", titleEn: "Old archives", intro: "Internet Archive에서 도서·잡지·영상·음원·이미지 항목의 메타데이터를 검색해요. 컬렉션과 파일마다 권리가 달라 원문 링크만 저장하고 직접 다운로드는 제공하지 않아요.", hint: "예: armor, street photography, fashion, newspaper", url: "https://archive.org/", examples: ["armor", "street photography", "fashion", "newspaper"], featured: { query: "street photography", kind: "art" }  },
  metweather: { title: "날씨와 빛", titleEn: "Weather & light", intro: "MET Norway의 위치 예보를 장면의 기온·구름·습도·바람·강수·빛 연속성 참고로 변환해요. 도시 이름 또는 위도·경도를 입력하며 실제 안전 판단에는 현지 공식 경보를 확인하세요.", hint: "예: 서울, 부산, 37.5665,126.9780, 파리", url: "https://api.met.no/", examples: ["서울", "부산", "37.5665,126.9780", "파리"] },
  kheritage: { title: "국가유산", titleEn: "Korean heritage", intro: "국가유산청 공식 Open API에서 명칭·분류·지역·관리기관·좌표를 검색해 한국 시대·장소 고증 보드에 저장하세요. 사진·해설·공공누리 유형은 상세 원문에서 별도로 확인해요.", hint: "예: 경복궁, 불국사, 성곽, 고분", url: "https://www.khs.go.kr/", examples: ["경복궁", "불국사", "성곽", "고분"], featured: { query: "경복궁", kind: "art" }  },
  neis: { title: "학교 배경", titleEn: "Schools", intro: "NEIS 학교 기본정보에서 학교명·학교급·설립구분·주소를 찾아 작품의 학교 배경 설정에 연결해요. 실제 학사일정과 행사는 학교·교육청 최신 공지를 다시 확인하세요.", hint: "예: 서울고등학교, 부산중학교", url: "https://open.neis.go.kr/", examples: ["서울고등학교", "부산중학교", "제주고등학교"] },
  tourapi: { title: "한국 장소", titleEn: "Places in Korea", intro: "한국관광공사 TourAPI에서 관광지·문화시설·주소·좌표를 검색해 실제 장소 기반 장면과 이동 동선 브리프로 저장해요. 영업·행사·사진 이용조건은 공식 원문을 확인하세요.", hint: "예: 성수동, 경복궁, 제주 오름, 부산 해변", url: "https://api.visitkorea.or.kr/", examples: ["성수동", "경복궁", "제주 오름", "부산 해변"], featured: { query: "경복궁", kind: "art" }  },
  korean: { title: "우리말 사전", titleEn: "Korean words", intro: "국립국어원 표준국어대사전의 표제어·품사·뜻풀이를 캐릭터 어휘 사전과 작품 용어집에 연결해요. 사전 예문은 작품 대사로 복제하지 않아요.", hint: "예: 서늘하다, 능청스럽다, 사투리", url: "https://stdict.korean.go.kr/", examples: ["서늘하다", "능청스럽다", "사투리", "고풍스럽다"] },
  smithsonian: { title: "스미스소니언", titleEn: "Smithsonian", intro: "Smithsonian Open Access에서 박물관·과학·문화유산 메타데이터를 탐색해요. 레코드 메타데이터와 미디어 권리를 분리해 원본 파일은 직접 가져오지 않아요.", hint: "예: kimono, armor, space, insects", url: "https://www.si.edu/openaccess", examples: ["kimono", "armor", "space", "insects"], featured: { query: "kimono", kind: "art" }  },
  wikimedia: { title: "백과 관심도", titleEn: "Wiki interest", intro: "한국어 위키백과 문서의 최근 30일 조회 추이를 검색 관심 참고 신호로 확인해요. 독자 수·매출·작품 성공 가능성이나 사실 검증 지표로 사용하지 않아요.", hint: "예: 경복궁, 웹툰, 조선, 우주", url: "https://pageviews.wmcloud.org/", examples: ["경복궁", "웹툰", "조선", "우주"] },
  europeana: { title: "유럽 유산", titleEn: "European heritage", intro: "유럽 박물관·도서관·아카이브의 통합 메타데이터를 찾아요. 각 원 제공기관의 rights statement를 최종 기준으로 사용하고 원본 소재 직접 반입은 차단해요.", hint: "예: costume, castle, manuscript, poster", url: "https://www.europeana.eu/", examples: ["costume", "castle", "manuscript", "poster"], featured: { query: "poster", kind: "art" }  },
  dpla: { title: "미국 역사", titleEn: "American history", intro: "미국 도서관·박물관·아카이브의 통합 메타데이터를 탐색해요. 원 제공기관의 현재 권리와 이용조건을 확인하도록 원문 링크만 저장해요.", hint: "예: street photography, newspaper, fashion, architecture", url: "https://dp.la/", examples: ["street photography", "newspaper", "fashion", "architecture"], featured: { query: "street photography", kind: "art" }  },
};

export const OPEN_DATA_PROVIDERS = [
  "ambientcg", "vam", "nasa", "gbif", "musicbrainz", "internetarchive",
  "kheritage", "neis", "tourapi", "korean", "smithsonian", "wikimedia",
  "europeana", "dpla",
] as const satisfies readonly ResourceSearchProvider[];

/**
 * 가입·서버 키 없이 바로 검색되는 공개 데이터 제공처 — 나머지는 무료 서버 키
 * 연결형이다. 허브(제공처 통계·카드 배지)와 상세 무대(접근 방식 칩)가 같은
 * 판정을 쓰도록 이 표가 단일 정본이다.
 */
export const OPEN_DATA_KEYLESS_PROVIDERS: ReadonlySet<ResourceProvider> = new Set([
  "ambientcg", "vam", "nasa", "gbif", "musicbrainz",
  "internetarchive", "kheritage", "wikimedia",
]);

/**
 * 한글 검색어를 영문으로 자동 변환해 보내는 제공처 (2026-10-06 실측 판정).
 * 기준: 제공처 인덱스가 영문인데 서버 단 변환이 없거나(met·nasa·vam·rijksmuseum은
 * 서버에도 같은 사전 변환이 있어 멱등) 클라이언트 변환이 결과를 바꾸는 경우.
 * 제외: kakao·bizinfo·kheritage·neis·tourapi·korean·wikimedia는 한글 네이티브라
 * 변환하면 오히려 깨지고, musicbrainz는 고유명사 검색이라 변환 대상이 아니며,
 * metweather는 지명 지오코딩이라 한글 지명이 그대로 동작한다.
 * googlefonts·gbif는 서버에 소규모 한글 별칭표가 있어 그 범위 밖 용어를 클라이언트
 * 사전이 보강한다. 단 gbif는 질의 전체가 별칭 키와 일치하면 서버 해석이 우선한다
 * (isServerAliasResolvedQuery).
 */
export const RESOURCE_SEARCH_TRANSLATED_PROVIDERS: ReadonlySet<ResourceSearchProvider> = new Set([
  "met", "polyhaven", "ambientcg", "nasa", "vam", "rijksmuseum",
  "googlefonts", "gbif", "internetarchive", "smithsonian", "europeana", "dpla",
]);

/**
 * 질의 전체를 서버 별칭표가 권위 있게 해석하는 경우인지 판정한다 (F-B14-1).
 * gbif는 서버에 한글 종명 별칭표(여우→Vulpes vulpes)가 있어, 질의가 별칭 키와
 * 정확히 일치하면 클라이언트 사전 변환보다 서버 해석이 우선해야 한다 — 사전이
 * 영문 일반명(fox)으로 먼저 바꾸면 GBIF 분류군 매칭이 확정되지 않아 정당한
 * 한글 검색이 0건이 된다. 별칭 범위 밖 용어는 종전대로 클라이언트 사전이 보강한다.
 */
export function isServerAliasResolvedQuery(provider: ResourceSearchProvider, query: string): boolean {
  return provider === "gbif" && resolveGbifSpeciesAlias(query) !== null;
}
