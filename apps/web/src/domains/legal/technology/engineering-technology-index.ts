import type { EngineeringStatus, LocalizedText } from "./engineering-story-content";

export interface TechnologyChapterSummary {
  readonly id: string;
  readonly order: number;
  readonly status: EngineeringStatus;
  readonly title: LocalizedText;
}

export interface TechnologyDossierSummary {
  readonly id: string;
  readonly status: EngineeringStatus;
  readonly title: LocalizedText;
}

export interface TechnologySummaryIndex {
  readonly atlasTotalCount: number;
  readonly atlasCategoryCounts: Readonly<Record<string, number>>;
  readonly storyChapterCount: number;
  readonly chapterStatusCounts: Readonly<Record<string, number>>;
  readonly storyGuideCount: number;
  readonly seminarLessonCount: number;
  readonly fieldNoteCount: number;
  readonly openApiCount: number;
  readonly playbookDossierCount: number;
  readonly benchmarkGroupCount: number;
  readonly reuseBlueprintCount: number;
  readonly chapters: readonly TechnologyChapterSummary[];
  readonly dossiers: readonly TechnologyDossierSummary[];
}

/**
 * 15 KiB 미만 경량 기술 허브 요약·검색 색인.
 * 상세 도감 카드·장문 챕터·발표 대본·현장 노트는 `/technology-data/*.json`에서 지연 로드한다.
 */
export const TECHNOLOGY_SUMMARY_INDEX: TechnologySummaryIndex = {
  atlasTotalCount: 211,
  atlasCategoryCounts: {"drawing":28,"local-first":17,"realtime":19,"virtual-space":16,"three-d":20,"ai":19,"interaction":14,"web-platform":28,"open-data":13,"platform-ops":37},
  storyChapterCount: 40,
  chapterStatusCounts: {"documented":4,"live":16,"configured":11,"experimental":9},
  storyGuideCount: 30,
  seminarLessonCount: 42,
  fieldNoteCount: 12,
  openApiCount: 8,
  playbookDossierCount: 10,
  benchmarkGroupCount: 5,
  reuseBlueprintCount: 6,
  chapters: [{"id":"product-intent","order":1,"status":"documented","title":{"ko":"왜 브라우저 웹툰 제작실인가","en":"Why a browser-native webtoon studio"}},{"id":"architecture","order":2,"status":"live","title":{"ko":"도메인 경계와 의존 방향","en":"Domain boundaries and dependency direction"}},{"id":"open-source","order":3,"status":"live","title":{"ko":"오픈소스를 역할별로 조합하는 법","en":"Composing open source by responsibility"}},{"id":"authentication","order":4,"status":"configured","title":{"ko":"로그인은 공급자보다 세션 경계가 먼저","en":"Session boundaries before provider logos"}},{"id":"storage","order":5,"status":"live","title":{"ko":"로컬 우선 저장과 개인 클라우드","en":"Local-first storage and personal cloud"}},{"id":"brush-engine","order":6,"status":"experimental","title":{"ko":"브러시 입력에서 문서 commit까지","en":"From brush input to document commit"}},{"id":"performance","order":7,"status":"live","title":{"ko":"웹 성능을 기능 계약으로 다루기","en":"Treating web performance as a feature contract"}},{"id":"licenses","order":8,"status":"live","title":{"ko":"코드와 창작 자산의 권리를 따로 관리","en":"Separate code rights from creative-asset rights"}},{"id":"crawling","order":9,"status":"documented","title":{"ko":"크롤링보다 출처와 재사용 권리부터","en":"Source and reuse rights before crawling"}},{"id":"quality","order":10,"status":"live","title":{"ko":"테스트를 사용자 여정과 연결","en":"Connecting tests to user journeys"}},{"id":"infrastructure","order":11,"status":"configured","title":{"ko":"무료 우선 인프라와 명시적 승격","en":"Free-first infrastructure with explicit promotion"}},{"id":"ai-routing","order":12,"status":"configured","title":{"ko":"AI 공급자를 제품 계약 뒤에 숨기기","en":"Putting AI providers behind a product contract"}},{"id":"image-generation","order":13,"status":"configured","title":{"ko":"이미지 생성에 기준 이미지의 역할을 보존","en":"Preserving reference roles in image generation"}},{"id":"sound-generation","order":14,"status":"configured","title":{"ko":"사운드 생성과 권리 정보를 같은 흐름에","en":"Keeping generated sound and rights in one flow"}},{"id":"delivery","order":15,"status":"live","title":{"ko":"웹, 발표와 영상이 같은 원본을 사용","en":"One source for web, decks and film"}},{"id":"worker-architecture","order":16,"status":"live","title":{"ko":"무거운 계산을 UI 스레드 밖으로 격리하는 법","en":"Isolating heavy computation from the UI thread"}},{"id":"pwa-continuity","order":17,"status":"live","title":{"ko":"설치보다 작업 연속성을 우선한 PWA","en":"A PWA designed for work continuity before installability"}},{"id":"browser-local-compute","order":18,"status":"live","title":{"ko":"브라우저를 로컬 제작 애플리케이션처럼 사용하기","en":"Using the browser as a local production application"}},{"id":"web-3d-engine","order":19,"status":"experimental","title":{"ko":"하나의 거대 엔진 대신 역할별 3D 권위 분리","en":"Separating 3D authority instead of adopting one giant engine"}},{"id":"blender-mcp-boundary","order":20,"status":"experimental","title":{"ko":"Blender 자동화와 MCP를 제품 권위에서 분리하기","en":"Separating Blender automation and MCP from product authority"}},{"id":"free-ai-routing","order":21,"status":"configured","title":{"ko":"무료 AI를 기능이 아니라 비용·실패 계약으로 설계하기","en":"Designing free-first AI as a cost and failure contract"}},{"id":"ai-assisted-engineering","order":22,"status":"documented","title":{"ko":"AI 제안을 검증 가능한 엔지니어링 산출물로 바꾸기","en":"Turning AI proposals into verifiable engineering artifacts"}},{"id":"cost-engineering","order":23,"status":"configured","title":{"ko":"무료 티어를 지키되 품질을 희생하지 않는 인프라","en":"Protecting free tiers without sacrificing product quality"}},{"id":"open-api-data","order":24,"status":"live","title":{"ko":"무료 Open API를 출처와 권리까지 포함해 연결하기","en":"Integrating free Open APIs with provenance and rights"}},{"id":"troubleshooting-evidence","order":25,"status":"documented","title":{"ko":"성공 사례보다 재현 가능한 실패 기록 남기기","en":"Recording reproducible failures, not only success stories"}},{"id":"social-identity-lifecycle","order":26,"status":"configured","title":{"ko":"소셜 로그인은 버튼이 아니라 계정 생애주기입니다","en":"Social login is an account lifecycle, not a row of buttons"}},{"id":"share-distribution-boundary","order":27,"status":"live","title":{"ko":"공유는 버튼 하나가 아니라 유입, 미리보기, 개인정보 계약입니다","en":"Sharing is an acquisition, preview and privacy contract—not one button"}},{"id":"collaborative-crdt-boundary","order":28,"status":"experimental","title":{"ko":"CRDT에는 협업 의미를, 대형 결과물에는 별도 저장 권위를","en":"CRDT owns collaborative meaning; large artifacts keep separate authority"}},{"id":"brush-render-authority","order":29,"status":"experimental","title":{"ko":"보이는 획과 저장되는 획이 같은 계약을 따르게 만들기","en":"Making the visible stroke and the stored stroke obey one contract"}},{"id":"webrtc-media-authority","order":30,"status":"experimental","title":{"ko":"문서 협업과 실시간 미디어를 서로 다른 권위로 운영하기","en":"Operating document collaboration and realtime media as separate authorities"}},{"id":"virtual-studio-world-authority","order":31,"status":"experimental","title":{"ko":"가상 공간을 장식이 아니라 제작 상태의 또 다른 투영으로","en":"Treating the virtual world as another projection of production state"}},{"id":"on-device-inference","order":32,"status":"live","title":{"ko":"서버 GPU 없이 브라우저에서 도는 AI 추론","en":"AI inference in the browser, with no server GPU"}},{"id":"storage-migration","order":33,"status":"live","title":{"ko":"localStorage에 쌓인 문서를 IndexedDB로 옮기는 법","en":"Moving documents out of localStorage into IndexedDB"}},{"id":"webtransport-transport","order":34,"status":"configured","title":{"ko":"WebTransport 클라이언트 소켓은 구현됐고, 켜는 배선과 서버 종단은 아직 없습니다","en":"The WebTransport client socket is built; the wiring and the server termination are not there yet"}},{"id":"on-device-translation","order":35,"status":"configured","title":{"ko":"한글 검색어는 기기를 떠나지 않고 영어가 됩니다","en":"Korean queries become English without leaving the device"}},{"id":"content-addressing","order":36,"status":"live","title":{"ko":"파일의 주소가 위치가 아니라 내용이면, 주소가 곧 검증입니다","en":"When a file's address is its content, the address is the verification"}},{"id":"nextgen-web-experiments","order":37,"status":"experimental","title":{"ko":"실험 API는 감지해서, 표지를 달고, 끌 수 있게 넣습니다","en":"Experimental APIs go in detected, labeled and switchable"}},{"id":"skp-model-import","order":38,"status":"live","title":{"ko":"SketchUp .skp 파일을 브라우저에서 GLB로 바꿔 가져옵니다","en":"SketchUp .skp files convert to GLB in the browser on import"}},{"id":"wasm-fixed-simd","order":39,"status":"experimental","title":{"ko":"Wasm 여섯 레인을 fixed SIMD로 다시 빌드했습니다","en":"Six Wasm lanes rebuilt with fixed SIMD"}},{"id":"turn-credential-issuance","order":40,"status":"configured","title":{"ko":"TURN은 쓰지 않습니다. STUN 하나로 고정하고, 막히면 프레즌스만 소켓으로 잇습니다","en":"No TURN — one STUN for everything, and a socket fallback for presence only"}}],
  dossiers: [{"id":"service-product-architecture","status":"live","title":{"ko":"검색 서비스에서 연결된 제작 운영체제로","en":"From discovery service to connected production system"}},{"id":"identity-sharing-growth","status":"configured","title":{"ko":"가입부터 공유 유입까지 신뢰 경계 연결","en":"Connecting trust boundaries from sign-in to shared acquisition"}},{"id":"brush-rendering-system","status":"experimental","title":{"ko":"브러시를 입력, 재료, 합성, 문서 시스템으로 분해","en":"Decomposing brushes into input, media, compositing and document systems"}},{"id":"crdt-collaboration","status":"experimental","title":{"ko":"동시 편집 의미와 대형 자산 전송을 분리","en":"Separating concurrent meaning from large-asset transport"}},{"id":"workers-native-like-performance","status":"live","title":{"ko":"메인 스레드, 작업 권위와 업데이트 수명주기 분리","en":"Separating main-thread work, job authority and update lifecycle"}},{"id":"virtual-studio-living-world","status":"experimental","title":{"ko":"프로젝트 상태를 살아 있는 공간으로 투영","en":"Projecting production state into a living spatial workspace"}},{"id":"multi-engine-3d-dcc","status":"experimental","title":{"ko":"한 엔진의 만능화 대신 전문 엔진 왕복","en":"Specialist round trips instead of one universal 3D engine"}},{"id":"ai-assisted-product-engineering","status":"experimental","title":{"ko":"AI를 기능, 공급자, 개발 도구의 세 층으로 분리","en":"Separating AI into product, provider and engineering-tool layers"}},{"id":"data-crawling-provenance","status":"live","title":{"ko":"수집보다 출처, 권리, 변경 감지부터","en":"Provenance, rights and drift detection before collection"}},{"id":"quality-delivery-promotion","status":"live","title":{"ko":"코드, 테스트, 발표, 홍보영상을 하나의 사실 원본으로","en":"One factual source for code, tests, decks and promotional film"}}],
};

export interface TechnologySearchHit {
  readonly kind: "chapter" | "dossier";
  readonly id: string;
  readonly title: LocalizedText;
}

export function searchTechnologySummary(query: string): readonly TechnologySearchHit[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const hits: TechnologySearchHit[] = [];
  for (const ch of TECHNOLOGY_SUMMARY_INDEX.chapters) {
    if (
      ch.id.toLowerCase().includes(normalized) ||
      ch.title.ko.toLowerCase().includes(normalized) ||
      ch.title.en.toLowerCase().includes(normalized)
    ) {
      hits.push({ kind: "chapter", id: ch.id, title: ch.title });
    }
  }
  for (const dossier of TECHNOLOGY_SUMMARY_INDEX.dossiers) {
    if (
      dossier.id.toLowerCase().includes(normalized) ||
      dossier.title.ko.toLowerCase().includes(normalized) ||
      dossier.title.en.toLowerCase().includes(normalized)
    ) {
      hits.push({ kind: "dossier", id: dossier.id, title: dossier.title });
    }
  }
  return hits;
}
