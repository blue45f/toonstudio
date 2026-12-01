/**
 * 생태계 전체 25개 벤치마킹 사이트 정직 비교 데이터 및 6축 레이더 기하 유틸리티.
 *
 * - 기존 드로잉·3D 데스크톱 6종 + 4대 확장 영역 19종(총 25개 공식 사이트) 수록
 * - 현재 구현(current) / 전환·확장 중(in-progress) / 타사 강점(competitor-strength) / 향후 목표(target) 분리
 * - `officialDomain`은 `new URL(officialUrl).hostname`에서 자동 도출해 경로 혼입을 방지한다.
 */

import type { BilingualText } from "./competitor-benchmark-data";

export {
  EPISODE_PIPELINE_STAGES,
  P2P_GPU_COMPARISON_ENTRIES,
  PIPELINE_HEATMAP_ROWS,
  type EpisodePipelineStage,
  type P2pGpuComparisonEntry,
  type PipelineCellState,
  type PipelineMatrixRow,
} from "./ecosystem-pipeline-and-gpu-data";

export const ECOSYSTEM_BENCHMARK_VERIFIED_AT = "2026-12-01" as const;

export type EcosystemSiteCategoryId =
  | "all"
  | "drawing-desktop"
  | "webtoon-saas"
  | "virtual-office"
  | "spatial-3d-ai"
  | "p2p-remote-gpu";

export type EcosystemDomainCategoryId = Exclude<EcosystemSiteCategoryId, "all">;
export type EcosystemStatusKind = "current" | "in-progress" | "competitor-strength" | "target";
export type ToonStudioDeliveryStatus = "current" | "in-progress" | "target";
export type EcosystemRadarAxisId =
  | "drawing-tactile"
  | "spatial-3d-npr"
  | "webtoon-plan-qa"
  | "virtual-office-2d"
  | "local-p2p-gpu"
  | "rights-bom-export";

export interface EcosystemRadarAxis {
  readonly id: EcosystemRadarAxisId;
  readonly shortLabel: BilingualText;
  readonly fullLabel: BilingualText;
  readonly toonstudioStatus: ToonStudioDeliveryStatus;
  readonly toonstudioNote: BilingualText;
}

export interface EcosystemBenchmarkSite {
  readonly id: string;
  readonly name: string;
  readonly koName?: string;
  readonly shortName: string;
  readonly categoryId: EcosystemDomainCategoryId;
  readonly officialUrl: string;
  readonly officialDomain: string;
  readonly toonstudioStatus: ToonStudioDeliveryStatus;
  readonly competitorStrength: BilingualText;
  readonly webtoonGap: BilingualText;
  readonly toonstudioResponse: BilingualText;
  readonly evidencePath: string;
  readonly radarScores: Readonly<Record<EcosystemRadarAxisId, number>>;
}

export interface EcosystemCategoryMeta {
  readonly id: EcosystemSiteCategoryId;
  readonly label: BilingualText;
  readonly summary: BilingualText;
}

export interface EcosystemRadarPoint {
  readonly axis: EcosystemRadarAxis;
  readonly angleRad: number;
  readonly x: number;
  readonly y: number;
  readonly labelX: number;
  readonly labelY: number;
  readonly score: number;
}

const bi = (ko: string, en: string): BilingualText => ({ ko, en });

export function deriveOfficialHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return url;
  }
}

export const ECOSYSTEM_STATUS_LABELS: Readonly<Record<EcosystemStatusKind, BilingualText>> = {
  current: bi("현재 구현", "Current"),
  "in-progress": bi("전환·확장 중", "In Progress"),
  "competitor-strength": bi("타사 강점", "Competitor Strength"),
  target: bi("향후 목표", "Target"),
};

export const ECOSYSTEM_CATEGORIES: readonly EcosystemCategoryMeta[] = [
  { id: "all", label: bi("전체", "All"), summary: bi("5개 영역 25개 벤치마킹 사이트 통합 대조", "Compare all 25 benchmarked sites across 5 domains") },
  { id: "drawing-desktop", label: bi("드로잉·3D 데스크톱", "Drawing & 3D Desktop"), summary: bi("핵심 설치형 작화·회화·3D 6종", "6 established drawing & 3D suites") },
  { id: "webtoon-saas", label: bi("웹툰 특화 SaaS", "Webtoon SaaS"), summary: bi("기획·검수·AI·배경 마켓 5종", "5 webtoon planning, review, AI & market platforms") },
  { id: "virtual-office", label: bi("가상 오피스·협업", "Virtual Office & Collab"), summary: bi("2D 가상 오피스·캔버스·문서 5종", "5 virtual office & live collaboration suites") },
  { id: "spatial-3d-ai", label: bi("3D 모델링·AI 에셋", "3D Modeling & AI Assets"), summary: bi("CAD·건축 배경·AI 메시·웹 3D 4종", "4 CAD, architectural 3D, AI mesh & web 3D tools") },
  { id: "p2p-remote-gpu", label: bi("P2P·원격 GPU", "P2P & Remote GPU"), summary: bi("개인 GPU 분산 렌더·원격 스트림 5종", "5 peer render farms & remote GPU tools") },
];

export const ECOSYSTEM_RADAR_AXES: readonly EcosystemRadarAxis[] = [
  { id: "drawing-tactile", shortLabel: bi("드로잉·질감", "Drawing"), fullLabel: bi("드로잉·안료 질감", "Drawing & Pigment Tactility"), toonstudioStatus: "current", toonstudioNote: bi("KM7 7밴드 분광·WASM 브러시 구현, 물리 수채 번짐 확장 중", "KM7 spectral & WASM brushes live; gravity fluid expanding") },
  { id: "spatial-3d-npr", shortLabel: bi("3D·등방 NPR", "3D & NPR"), fullLabel: bi("3D 세트·등방 NPR 선화", "3D Sets & Isotropic NPR Lineart"), toonstudioStatus: "current", toonstudioNote: bi("OpenSKP·HLR 벡터 선화·VRM 포즈·다이렉트 CAD 내장", "In-browser OpenSKP, HLR lineart, VRM & direct CAD") },
  { id: "webtoon-plan-qa", shortLabel: bi("웹툰 기획·검수", "Plan & QA"), fullLabel: bi("웹툰 기획·핀 검수", "Webtoon Planning & Pin QA"), toonstudioStatus: "current", toonstudioNote: bi("스토리바이블·대사 일괄·좌표 핀 검수·10단계 핸드오프", "Story bible, batch dialogue, pin QA & 10-stage handoffs") },
  { id: "virtual-office-2d", shortLabel: bi("2D 가상 오피스", "Virtual Office"), fullLabel: bi("2D 가상 스튜디오", "2D Virtual Studio Office"), toonstudioStatus: "in-progress", toonstudioNote: bi("공간 캠퍼스·원고 핀 구현, 대규모 팀 상주 실증 확장 중", "Spatial campus & pins live; large-team validation expanding") },
  { id: "local-p2p-gpu", shortLabel: bi("로컬·P2P GPU", "Local & P2P GPU"), fullLabel: bi("로컬·P2P 개인 GPU", "Local & P2P Home GPU"), toonstudioStatus: "target", toonstudioNote: bi("로컬 WebGPU/OPFS·/devices 현재 구현, E2EE P2P 홈 GPU·안전핀은 향후 목표", "Local WebGPU/OPFS & /devices live; E2EE P2P home GPU & credit cap are Target") },
  { id: "rights-bom-export", shortLabel: bi("저작권·출고 BOM", "Rights BOM"), fullLabel: bi("저작권 검증·출고 BOM", "Rights BOM & Delivery Export"), toonstudioStatus: "current", toonstudioNote: bi("출고 전 Rights BOM 자동 검증·다국어 식자·규격 슬라이스", "Fail-closed Rights BOM, localization & platform slicing") },
];

/** 현재 구현(Current) 범위만 반영한 편집 추정 지수 (0~100, 실측 FPS 아님). */
export const TOONSTUDIO_CURRENT_RADAR_SCORES: Readonly<Record<EcosystemRadarAxisId, number>> = {
  "drawing-tactile": 86,
  "spatial-3d-npr": 90,
  "webtoon-plan-qa": 88,
  "virtual-office-2d": 60,
  "local-p2p-gpu": 48,
  "rights-bom-export": 94,
};

/** 전환·확장 중 및 향후 목표(In Progress / Target) 로드맵 포함 편집 추정 지수 (점선 확장 폴리곤용). */
export const TOONSTUDIO_RADAR_SCORES: Readonly<Record<EcosystemRadarAxisId, number>> = {
  "drawing-tactile": 86,
  "spatial-3d-npr": 90,
  "webtoon-plan-qa": 88,
  "virtual-office-2d": 82,
  "local-p2p-gpu": 74,
  "rights-bom-export": 94,
};

type ScoreTuple = readonly [number, number, number, number, number, number];

function buildSite(
  id: string,
  name: string,
  shortName: string,
  categoryId: EcosystemDomainCategoryId,
  officialUrl: string,
  toonstudioStatus: ToonStudioDeliveryStatus,
  competitorStrength: BilingualText,
  webtoonGap: BilingualText,
  toonstudioResponse: BilingualText,
  evidencePath: string,
  scores: ScoreTuple,
  koName?: string,
): EcosystemBenchmarkSite {
  return {
    id,
    name,
    koName,
    shortName,
    categoryId,
    officialUrl,
    officialDomain: deriveOfficialHostname(officialUrl),
    toonstudioStatus,
    competitorStrength,
    webtoonGap,
    toonstudioResponse,
    evidencePath,
    radarScores: {
      "drawing-tactile": scores[0],
      "spatial-3d-npr": scores[1],
      "webtoon-plan-qa": scores[2],
      "virtual-office-2d": scores[3],
      "local-p2p-gpu": scores[4],
      "rights-bom-export": scores[5],
    },
  };
}

export const ECOSYSTEM_BENCHMARK_SITES: readonly EcosystemBenchmarkSite[] = [
  // 1. 드로잉·3D 데스크톱 (6개)
  buildSite(
    "clip-studio-paint", "Clip Studio Paint", "CSP", "drawing-desktop",
    "https://www.clipstudio.net", "current",
    bi("10년 이상 다져진 벡터 선화·필압 안정성, 수만 종 ASSETS 소재 생태계, EX 3D LT 변환", "Over a decade of vector inking and pen-pressure stability, vast ASSETS catalog and EX 3D LT extraction"),
    bi("설치·기기별 좌석 관리가 필요하고 실시간 CRDT 동시 편집·자동 Rights BOM 검수가 분리됨", "Needs per-device installs/seats without live CRDT sync or automated Rights BOM"),
    bi("현재 구현: 설치 0초 웹 KM7 분광 브러시·PSD/ABR 반입·Rights BOM 출고. 소재 마켓 규모는 CSP 강점으로 인정", "Current: zero-install web KM7 brushes, PSD/ABR import & Rights BOM; credits CSP's ASSETS depth"),
    "apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts",
    [98, 76, 54, 10, 35, 48],
  ),
  buildSite(
    "procreate", "Procreate", "Procreate", "drawing-desktop",
    "https://procreate.com", "current",
    bi("iPad Apple Pencil 최적 터치 드로잉, 1회 일시불 구매, 군더더기 없는 캔버스 몰입 UI", "Apple Pencil tuned iPad ergonomics, one-time fee and distraction-free canvas UI"),
    bi("iPadOS 전용으로 PC 분업·3D 배경 세트 조립·세로 웹툰 다국어 식자·팀 검수 파이프라인 부재", "iPadOS-only without desktop handoff, 3D staging, multilingual lettering or team QA"),
    bi("현재 구현: 크로스-OS 브라우저 연속 작화와 PSD 반입·3D 배경·출고 통합. iPad 단독 쾌적함은 타사 강점 유지", "Current: cross-OS browser continuity with PSD import, 3D sets & delivery; respects Procreate's iPad feel"),
    "apps/web/src/domains/creator/studio-opfs-filesystem.ts",
    [95, 28, 18, 0, 30, 15],
  ),
  buildSite(
    "adobe-photoshop", "Adobe Photoshop", "Photoshop", "drawing-desktop",
    "https://www.adobe.com/products/photoshop.html", "current",
    bi("CMYK 인쇄 교정·16/32비트 정밀 합성·스마트 오브젝트·C2PA Content Credentials 표준", "Gold-standard CMYK print proofing, deep compositing, Smart Objects and C2PA provenance"),
    bi("내장 3D 워크스페이스 종료, 지속 구독 비용, 웹툰 세로 스크롤 식자·분업 검수는 외부 스크립트 의존", "Retired native 3D workspace, ongoing seat fees and script-dependent webtoon assembly"),
    bi("현재 구현: ag-psd 레이어 왕복·로컬 PatchMatch·Rights BOM 검증. 인쇄 CMYK 교정은 Photoshop 공존 권장", "Current: ag-psd round-trip, local PatchMatch & Rights BOM; recommends Photoshop for CMYK print"),
    "apps/web/src/domains/creator/imaging-pro/studio-patchmatch-inpaint-and-freqsep.ts",
    [92, 14, 38, 12, 30, 68],
  ),
  buildSite(
    "rebelle-7", "Rebelle 7", "Rebelle 7", "drawing-desktop",
    "https://www.escapemotions.com/products/rebelle", "in-progress",
    bi("실시간 중력 수채 번짐·건조 시뮬레이션·두꺼운 유화 임파스토·나노피그먼트 종이 반응성 최강", "Unmatched gravity watercolor flow, drying physics, thick impasto and paper granulation"),
    bi("회화 원화 전용 데스크톱 앱으로 3D 배경·말풍선 식자·협업·웹툰 출고 공정 전체가 별도 툴 필요", "Painterly desktop specialist requiring external tools for 3D sets, balloons, collab and slicing"),
    bi("전환·확장 중: KM7 7밴드 분광 혼색은 현재 구현, 심층 유체 수채 번짐은 확장 중이며 고해상도 PNG/PSD 결합 지원", "In Progress: KM7 spectral mixing is live while fluid physics expands; supports painterly PNG/PSD import"),
    "apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts",
    [100, 0, 5, 0, 28, 10],
  ),
  buildSite(
    "blender", "Blender", "Blender", "drawing-desktop",
    "https://www.blender.org", "current",
    bi("100% 무료 GPL 풀스택 3D DCC, Cycles 패스트레이싱 · EEVEE 실시간 래스터, Geometry Nodes, Grease Pencil", "Free GPL full 3D DCC with Cycles path tracing, EEVEE real-time rasterizer, Geometry Nodes and Grease Pencil"),
    bi("높은 학습 곡선과 데스크톱 전용 실행, 웹툰 세로 스크롤 식자·팀 핀 검수·Rights BOM 출고 미내장", "Steep learning curve, desktop-only runtime and no built-in vertical webtoon lettering or BOM"),
    bi("현재 구현: GLB/VRM 오픈 포맷 반입·HLR 벡터 선화·2D 컷 직결로 Blender와 최고의 보완 파트너 구성", "Current: open GLB/VRM import, HLR vector lineart & direct 2D panel handoff pairing cleanly with Blender"),
    "apps/web/src/domains/creator/scene3d-pro/studio-3d-vector-lineart-hlr.ts",
    [52, 100, 18, 0, 55, 18],
  ),
  buildSite(
    "ibispaint", "ibisPaint", "ibisPaint", "drawing-desktop",
    "https://ibispaint.com", "current",
    bi("스마트폰·저사양 태블릿 즉시 진입, 방대한 QR 브러시 공유 커뮤니티, 간편한 컷 분할·타임랩스", "Lightweight phone/tablet launch, large QR brush community, quick frame divider & timelapses"),
    bi("무료 PC 일일 시간 제한·광고 존재, 건축 3D 배경 조립·실시간 팀 협업·Rights BOM 출고 미지원", "Free PC time limits/ads and no architectural 3D sets, live team editing or Rights BOM"),
    bi("현재 구현: 광고·시간 제한 없는 크로스-OS 웹 캔버스와 PSD 프리플라이트 반입으로 3D·협업·출고로 이어짐", "Current: ad-free, time-unlimited cross-OS browser canvas with PSD preflight import into 3D, collab & delivery"),
    "packages/studio-format-gateway/src/psd-preflight-parser.ts",
    [82, 24, 28, 0, 22, 14],
  ),

  // 2. 웹툰 특화 기획·검수·AI SaaS (5개)
  buildSite(
    "plotr", "PLOTR", "PLOTR", "webtoon-saas",
    "https://plotr.studio", "current",
    bi("웹툰·웹소설 작가 맞춤형 시놉시스·플롯 카드·인물 관계도·회차 구성 기획 인터페이스", "Dedicated Korean story-planning UX for synopses, plot cards, character charts and outlines"),
    bi("기획 문서 완료 후 3D 배경·선화·채색·식자 단계는 외부 작화 툴로 수동 복사·전환 필요", "Requires manual copy-paste into external drawing/3D apps once script planning ends"),
    bi("현재 구현: StoryBibleCrosslink·대사 일괄 패널·10단계 핸드오프를 캔버스와 동일 작업대에 직결", "Current: links StoryBible crosslinks, batch dialogue & 10-stage handoffs directly to the live canvas"),
    "apps/web/src/domains/creator/StoryBibleCrosslinkPanel.tsx",
    [0, 0, 84, 15, 0, 12],
    "PLOTR (플로터)",
  ),
  buildSite(
    "creco", "CRECO", "CRECO", "webtoon-saas",
    "https://creco.so", "current",
    bi("국내 웹툰 스튜디오·에이전시 실무에 특화된 회차 버전 비교, 좌표 피드백 핀, 일정·공정 검수", "Battle-tested Korean webtoon studio review platform with version diffs, spatial pins and schedules"),
    bi("완성 이미지 업로드 후 사후 검수 중심이라 수정 시 로컬 작화 앱과 웹 검수창을 계속 왕복", "Post-export review loop forces constant re-uploads between local drawing tools and browser review"),
    bi("현재 구현: 캔버스 레이어와 같은 좌표계에 핀 검수·승인 비교(`StudioPinnedReviewPanel`)를 통합", "Current: embeds spatial review pins & approved cut comparisons directly on editable canvas coordinates"),
    "apps/web/src/domains/creator/virtual-space/StudioPinnedReviewPanel.tsx",
    [0, 0, 92, 35, 0, 30],
    "CRECO (크레코)",
  ),
  buildSite(
    "tooning", "Tooning", "Tooning", "webtoon-saas",
    "https://tooning.io", "current",
    bi("비전공자·교육 현장도 즉시 컷을 완성하는 풍부한 자체 2D/3D 템플릿·캐릭터 리소스·AI 생성 편의성", "Accessible turnkey 2D/3D comic templates, character packs and fast AI creation for education"),
    bi("상업 연재 프로 작가의 커스텀 브러시·세밀한 3D/CAD 수정·생성형 배제 저작권 감사는 제한적", "Limited custom pro-artist brushwork, CAD editing and non-generative commercial provenance gating"),
    bi("현재 구현: 학습 배제 결정적 보조(Watershed 밑색·PatchMatch·HLR)와 프로 작화·Rights BOM 동시 제공", "Current: combines zero-training deterministic assist (Watershed/PatchMatch/HLR) with pro drawing & BOM"),
    "apps/web/src/domains/creator/imaging-pro/studio-watershed-lineart-colorizer.ts",
    [36, 52, 62, 10, 0, 34],
    "Tooning (투닝)",
  ),
  buildSite(
    "gentoon", "GenToon", "GenToon", "webtoon-saas",
    "https://www.gentoon.ai", "current",
    bi("프롬프트·캐릭터 일관성 기반 고속 AI 웹툰 컷 생성과 빠른 콘티·아이디어 시각화 속도", "Fast prompt-driven AI webtoon panel generation and rapid visual concept prototyping"),
    bi("생성형 결과물의 레이어 분해·정밀 선화 수정·상업 연재 저작권 분쟁 리스크 관리가 별도 과제", "Generative outputs lack native editable layer stacks and raise commercial copyright auditing friction"),
    bi("현재 구현: 비학습 온디바이스 보조(`ondevice-zero-token-router`)와 출고 전 Rights BOM 영수증 검증", "Current: zero-training on-device deterministic assist paired with fail-closed Rights BOM provenance"),
    "apps/web/src/domains/creator/free-ai-edge-optimizer/ondevice-zero-token-router.ts",
    [20, 28, 58, 0, 0, 22],
    "GenToon (젠툰)",
  ),
  buildSite(
    "acon3d-snaptoon", "ACON3D / Snaptoon", "ACON3D", "webtoon-saas",
    "https://www.acon3d.com", "current",
    bi("로판·현대·무협 등 국내 웹툰 장르 특화 상업 3D 배경 카탈로그와 스냅툰/에이블러 렌더 뷰어", "Genre-specialized Korean webtoon commercial 3D background catalog with Snaptoon/ABler rendering viewers"),
    bi("구매한 `.skp`/배경 렌더 결과와 2D 작화·식자·라이선스 영수증 대조가 여러 프로그램으로 분절됨", "Purchased `.skp` renders, 2D painting, lettering and license receipts remain split across apps"),
    bi("현재 구현: 구매한 `.skp`·`.glb`를 OpenSKP로 직접 불러와 선화 추출하고 Rights BOM에 라이선스 출처를 기록", "Current: imports purchased `.skp`/`.glb` directly via OpenSKP and logs license receipts in Rights BOM"),
    "apps/web/src/domains/creator/bg3d/studio-bg3d-skp-converter.ts",
    [0, 86, 20, 0, 15, 56],
  ),

  // 3. 2D 가상 오피스·협업 (5개)
  buildSite(
    "gather-town", "Gather Town", "Gather", "virtual-office",
    "https://www.gather.town", "in-progress",
    bi("대규모 원격 팀·컨퍼런스에서 검증된 2D 타일 공간 이동과 안정적 근접 화상·음성 오피스 인프라", "Proven 2D proximity video/audio virtual office trusted by distributed remote teams and events"),
    bi("원고 캔버스·3D 세트·컷 좌표 핀과 직접 연결되지 않아 회의실과 작업 앱이 분리됨", "Disconnected from live episode canvases, 3D sets and panel pins, splitting meetings from production"),
    bi("전환·확장 중: 2D 공간 캠퍼스·원고 핀 직결은 현재 구현, 대규모 동시 화상 상주 실증은 확장 중", "In Progress: 2D spatial campus linked to episode pins is live; large-scale concurrent video rooms expanding"),
    "apps/web/src/app/spatial-campus/SpatialCampusFrame.tsx",
    [0, 0, 22, 98, 10, 0],
  ),
  buildSite(
    "zep", "ZEP", "ZEP", "virtual-office",
    "https://zep.us", "in-progress",
    bi("수백~수천 명 동시 접속을 지원하는 한국 친화 2D 메타버스, 교육·행사 미니앱 생태계와 모바일 접근성", "Korean-friendly 2D metaverse supporting hundreds to thousands of concurrent attendees with mini-apps and mobile support"),
    bi("행사·강의 공간에 최적화돼 있어 웹툰 원고 레이어 잠금, 분업 공정표, 출고 BOM과는 별개 시스템", "Built for events/classrooms rather than episode layer locking, webtoon handoff boards or Rights BOM"),
    bi("전환·확장 중: 공간 캠퍼스·직군별 분업 콕핏(`StudioLiveLayerSeatDivisionBench`) 구현 및 팀 운영 실증 확대 중", "In Progress: spatial campus & role-seat division bench live; scaling team-room validation"),
    "apps/web/src/domains/creator/live/StudioLiveLayerSeatDivisionBench.tsx",
    [0, 0, 18, 95, 8, 0],
  ),
  buildSite(
    "sowork", "SoWork", "SoWork", "virtual-office",
    "https://www.sowork.com", "in-progress",
    bi("원격 오피스 일상 커뮤니케이션, AI 회의 요약, 팀 상태 표시와 깔끔한 가상 업무 공간 UX", "Polished remote office UX with instant team presence, daily standups and AI meeting summaries"),
    bi("일반 SaaS 팀 커뮤니케이션 특화로 웹툰 컷 검수·레이어 협업·3D 배경 제작 흐름이 없음", "Tailored to general SaaS teams without comic canvas review, layer handoffs or 3D background tools"),
    bi("전환·확장 중: 스튜디오 허들·핀 리뷰·한국 웹툰 10단계 공정 핸드오프를 가상 공간과 함께 제공", "In Progress: pairs studio huddles and pin review with Korean 10-stage webtoon handoff governance"),
    "apps/web/src/domains/creator/academy-and-roles/korean-10stage-cut-handoff.ts",
    [0, 0, 30, 88, 0, 0],
  ),
  buildSite(
    "figma", "Figma", "Figma", "virtual-office",
    "https://www.figma.com", "in-progress",
    bi("업계 최고 수준의 브라우저 멀티플레이어 벡터 캔버스, 디자인 시스템, 코멘트 핀과 플러그인 생태계", "Industry-leading browser multiplayer vector engine, design systems, comment pins and plugins"),
    bi("UI 벡터 디자인 특화로 필압 래스터 브러시·KM7 분광 채색·3D 배경 NPR 선화·웹툰 슬라이스 출고 부재", "Focused on UI vectors rather than pressure raster painting, spectral mixing, 3D NPR or slicing"),
    bi("전환·확장 중: Yjs CRDT 실시간 동기화·핀 리뷰·OPFS 오프라인 저장 구현, 대형 팀 동시 편집 실증 확장 중", "In Progress: Yjs CRDT sync, pin review & OPFS offline journals live; scaling multi-seat stress tests"),
    "apps/web/src/domains/creator/live/StudioLiveCollaborationProvider.tsx",
    [34, 8, 66, 76, 16, 22],
  ),
  buildSite(
    "notion", "Notion", "Notion", "virtual-office",
    "https://www.notion.so", "current",
    bi("유연한 관계형 데이터베이스·위키·일정 보드·팀 문서 협업의 사실상 표준 워크스페이스", "Flexible relational databases, wikis, schedules and team knowledge collaboration standard"),
    bi("설정집·대본을 문서로 관리할 때 실제 원고 컷·말풍선 레이어·라이선스 BOM과 자동 동기화되지 않음", "Story bibles and scripts stay detached from live artwork layers, speech bubbles and license ledgers"),
    bi("현재 구현: 스토리바이블·대사 일괄 패널·출고 BOM을 프로젝트 로컬 DB 안에서 원고와 직접 연동", "Current: keeps story bible, batch dialogue and Rights BOM synchronized inside the live episode database"),
    "apps/web/src/domains/creator/StudioDialogueBatchPanel.tsx",
    [0, 0, 78, 42, 0, 25],
  ),

  // 4. 3D 형태 모델링·AI 에셋 (4개)
  buildSite(
    "shapr3d", "Shapr3D", "Shapr3D", "spatial-3d-ai",
    "https://www.shapr3d.com", "in-progress",
    bi("Parasolid B-Rep 정밀 공학 CAD 커널, 치수 구속 스케치, iPad Apple Pencil 직관적 필렛/챔퍼 UX", "True Parasolid B-Rep precision CAD kernel, parametric constraints and superb Apple Pencil gestures"),
    bi("기계·제품 설계용 구독형 툴로 웹툰 2D 컷 선화 추출·말풍선·분업 협업 파이프라인이 없음", "Subscription industrial CAD tool without webtoon 2D ink extraction, lettering or collaboration"),
    bi("전환·확장 중: 다이렉트 CAD 제스처(`studio-hybrid-cad-direct-gestures`)와 솔리드 커널 구현. 정밀 제조 CAD는 Shapr3D 강점", "In Progress: direct CAD gestures & solid kernel live for comic props; credits Shapr3D for B-Rep CAD"),
    "apps/web/src/domains/creator/hybrid-dcc/studio-hybrid-cad-direct-gestures.ts",
    [12, 84, 0, 15, 20, 16],
  ),
  buildSite(
    "sketchup", "SketchUp", "SketchUp", "spatial-3d-ai",
    "https://www.sketchup.com", "current",
    bi("국내 웹툰 배경 표준 `.skp` 포맷 원본 호환, 3D Warehouse 생태계, 초대형 건축 모델 처리", "Native `.skp` Korean webtoon background standard, vast 3D Warehouse and massive building models"),
    bi("연간 Pro 구독 비용과 2D 작화·식자 앱으로의 반복 이미지 캡처·재렌더 마찰 발생", "Annual Pro subscription cost plus repeated angle capture and PNG re-export loops into 2D apps"),
    bi("현재 구현: OpenSKP 브라우저 변환기(256 MiB 가드 명시)로 `.skp` 씬·카메라를 2D 원고 선화로 직결", "Current: in-browser OpenSKP converter (256 MiB guard) connecting `.skp` cameras directly to 2D lineart"),
    "apps/web/src/domains/creator/bg3d/studio-bg3d-skp-converter.ts",
    [0, 92, 10, 12, 18, 12],
  ),
  buildSite(
    "meshy", "Meshy", "Meshy", "spatial-3d-ai",
    "https://www.meshy.ai", "current",
    bi("텍스트·이미지에서 3D 소품 메시와 PBR 텍스처를 빠르게 생성·리메시하는 클라우드 AI 속도", "Rapid cloud text/image-to-3D prop generation, remeshing and PBR texture synthesis"),
    bi("클라우드 생성 크레딧 과금, 토폴로지 정리와 웹툰 NPR 선화·상업 권리 BOM 연계는 별도 검증 필요", "Cloud credit costs plus separate cleanup, NPR lineart extraction and commercial rights verification"),
    bi("현재 구현: 생성된 GLB 반입·품질 점검·NPR 선화 변환과 Rights BOM 라이선스 기록으로 안전하게 결합", "Current: imports external GLB props with topology QA, NPR lineart bridge & Rights BOM tracking"),
    "apps/web/src/domains/creator/delivery-pack/rights-bom-validator.ts",
    [0, 74, 8, 0, 0, 20],
  ),
  buildSite(
    "spline", "Spline", "Spline", "spatial-3d-ai",
    "https://spline.design", "current",
    bi("설치 없는 브라우저 3D 디자인, 인터랙티브 웹 임베드·상태 머신·실시간 물리 퍼블리싱 완성도", "Frictionless browser 3D design with interactive web embeds, state machines and live physics"),
    bi("웹 인터랙티브 3D 모션 특화로 웹툰 세로 스크롤 컷 선화·2D 브러시 채색·식자 출고 기능은 없음", "Built for interactive web embeds rather than comic panel lineart, 2D painting or episode slicing"),
    bi("현재 구현: 브라우저 WebGPU 3D 뷰포트를 웹툰 HLR 선화·VRM 포즈·2D KM7 캔버스와 단일 파이프라인 통합", "Current: integrates browser WebGPU 3D staging directly with HLR lineart, VRM poses & 2D KM7 painting"),
    "apps/web/src/domains/creator/vrm/studio-vrm-texture-paint-device-tier.ts",
    [10, 78, 12, 48, 20, 10],
  ),

  // 5. P2P·원격 개인 GPU 렌더 팜 & 분산 연산 (5개)
  buildSite(
    "blender-crowdrender", "Blender CrowdRender", "CrowdRender", "p2p-remote-gpu",
    "https://www.crowd-render.com", "target",
    bi("보유한 여러 PC의 Blender 노드를 묶어 Cycles/EEVEE 렌더 부하를 분산하는 검증된 애드온 구조", "Proven multi-node Blender add-on distributing Cycles/EEVEE render frames across owned machines"),
    bi("Blender 데스크톱 설치와 동일 애드온 환경이 필요하며 브라우저 2D/3D 웹툰 캔버스와 직결되지 않음", "Requires desktop Blender installs across nodes and does not connect to browser 2D/3D canvases"),
    bi("향후 목표: 로컬 브라우저 WebGPU/OPFS는 현재 구현, WebRTC STUN + FastCDC 타일 분산 홈 GPU는 목표 로드맵", "Target: local browser WebGPU/OPFS is live; WebRTC STUN + FastCDC tile home-GPU offload is on Target roadmap"),
    "apps/web/src/domains/creator/studio-multi-device-guide-and-peripherals/StudioMultiDeviceGuidePage.tsx",
    [0, 60, 0, 0, 82, 0],
  ),
  buildSite(
    "sheepit-render-farm", "SheepIt Render Farm", "SheepIt", "p2p-remote-gpu",
    "https://www.sheepit-renderfarm.com", "target",
    bi("커뮤니티 포인트 상호 품앗이로 고사양 Blender 시퀀스를 무료 분산 렌더하는 독창적 P2P 모델", "Inventive volunteer point-exchange render farm enabling zero-cash Blender frame rendering"),
    bi("미공개 상업 원고·NDA 프로젝트 파일이 제3자 커뮤니티 워커로 배포돼 보안·유출 통제가 어려움", "Distributing unreleased NDA commercial webtoon files to third-party volunteer workers risks leaks"),
    bi("향후 목표: 제3자 워커 대신 작가·팀 본인 소유 기기 간 MLS/SFrame E2EE 직결 홈 GPU 오프로드로 NDA 보호", "Target: restricts peer GPU offload to owned devices with MLS/SFrame E2EE for strict NDA safety"),
    "apps/web/src/domains/creator/studio-opfs-filesystem.ts",
    [0, 52, 0, 0, 76, 0],
  ),
  buildSite(
    "sunshine-moonlight", "Sunshine + Moonlight / MoonlightWeb", "MoonlightWeb", "p2p-remote-gpu",
    "https://moonlight-stream.org", "target",
    bi("오픈소스 초저지연 원격 게임·데스크톱 스트리밍, 브라우저(MoonlightWeb) 접속 및 자체 호스트 소유권", "Open-source ultra-low-latency desktop streaming with self-hosted ownership and browser client"),
    bi("화면 전체 픽셀 영상 스트림 전송 방식이라 대역폭 소모가 크고 레이어·벡터·타일 구조화 동기화 불가", "Streams full-screen video pixels rather than structured layers, vectors or deduplicated canvas tiles"),
    bi("향후 목표: 픽셀 영상 대신 64 KB FastCDC 타일·레이어 패스 차분 전송으로 대역폭 절감 설계 목표", "Target: structured 64 KB FastCDC tile/layer-pass diff sync instead of raw pixel video streams"),
    "apps/web/src/domains/creator/studio-multi-device-guide-and-peripherals/StudioMultiDeviceGuidePage.tsx",
    [20, 24, 0, 10, 86, 0],
  ),
  buildSite(
    "parsec", "Parsec", "Parsec", "p2p-remote-gpu",
    "https://parsec.app", "in-progress",
    bi("크리에이티브 스튜디오에서 널리 쓰이는 초저지연 원격 워크스테이션 접속·필압 태블릿 패스스루·팀 권한", "Studio-proven low-latency remote workstation access with stylus passthrough and team permissions"),
    bi("원격 데스크톱 1:1 점유·영상 스트림 구조와 팀 구독 과금이 필요하며 오프라인 로컬 편집은 불가", "Requires single-host video stream occupancy and paid team seats without local-first offline editing"),
    bi("전환·확장 중: 오프라인 OPFS 정본과 `/devices` 보조기기 브리지는 현재 구현, 선택형 홈 GPU 오프로드는 목표 단계", "In Progress: offline OPFS authority & /devices peripheral hub live; optional home-GPU offload on Target roadmap"),
    "apps/web/src/domains/creator/studio-multi-device-guide-and-peripherals/StudioMultiDeviceGuidePage.tsx",
    [28, 30, 10, 24, 88, 0],
  ),
  buildSite(
    "exo", "Exo", "Exo", "p2p-remote-gpu",
    "https://github.com/exo-explore/exo", "target",
    bi("집 안의 Mac·PC·GPU 기기를 P2P로 자동 발견·묶어 대형 로컬 AI 모델을 분산 추론하는 오픈소스 클러스터", "Open-source P2P discovery clustering home Macs/PCs/GPUs to run large local AI models collaboratively"),
    bi("CLI/로컬 추론 클러스터 특화라 웹툰 캔버스·3D 선화 패스·브라우저 E2EE 세션 통합 UX가 별도 필요", "Focused on CLI local model inference without browser comic canvas, 3D pass routing or E2EE room UX"),
    bi("향후 목표: 로컬 우선 결정적 보조는 현재 구현, 본인 기기 간 WebRTC STUN + MLS/SFrame 분산 GPU 연산은 목표 로드맵", "Target: local deterministic assist is live today; personal-device WebRTC + MLS/SFrame GPU clustering on Target roadmap"),
    "apps/web/src/domains/creator/free-ai-edge-optimizer/ondevice-zero-token-router.ts",
    [0, 10, 0, 0, 92, 0],
  ),
];

export function getSitesByCategory(categoryId: EcosystemSiteCategoryId): readonly EcosystemBenchmarkSite[] {
  if (categoryId === "all") return ECOSYSTEM_BENCHMARK_SITES;
  return ECOSYSTEM_BENCHMARK_SITES.filter((entry) => entry.categoryId === categoryId);
}

export function getEcosystemSiteById(id: string): EcosystemBenchmarkSite {
  return ECOSYSTEM_BENCHMARK_SITES.find((entry) => entry.id === id) ?? ECOSYSTEM_BENCHMARK_SITES[0]!;
}

export function getEcosystemSiteDisplayName(
  site: EcosystemBenchmarkSite,
  locale: "ko" | "en",
): string {
  return locale === "ko" && site.koName ? site.koName : site.name;
}

export function computeEcosystemRadarGeometry(
  scores: Readonly<Record<EcosystemRadarAxisId, number>>,
  centerX = 240,
  centerY = 192,
  radius = 114,
  labelOffset = 30,
  axes: readonly EcosystemRadarAxis[] = ECOSYSTEM_RADAR_AXES,
): readonly EcosystemRadarPoint[] {
  const count = axes.length;
  if (count === 0) return [];
  const safeCx = Number.isFinite(centerX) ? centerX : 240;
  const safeCy = Number.isFinite(centerY) ? centerY : 192;
  const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 114;
  const safeOffset = Number.isFinite(labelOffset) ? labelOffset : 30;

  return axes.map((axis, index) => {
    const raw = scores[axis.id];
    const score = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
    const angleRad = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    const ratio = score / 100;
    const x = Math.round((safeCx + Math.cos(angleRad) * safeRadius * ratio) * 10) / 10;
    const y = Math.round((safeCy + Math.sin(angleRad) * safeRadius * ratio) * 10) / 10;
    const labelX = Math.round((safeCx + Math.cos(angleRad) * (safeRadius + safeOffset)) * 10) / 10;
    const labelY = Math.round((safeCy + Math.sin(angleRad) * (safeRadius + safeOffset)) * 10) / 10;
    return { axis, angleRad, x, y, labelX, labelY, score };
  });
}

export function buildEcosystemRadarRing(
  ringRatio: number,
  centerX = 240,
  centerY = 192,
  radius = 114,
  axisCount = ECOSYSTEM_RADAR_AXES.length,
): string {
  if (axisCount <= 0 || !Number.isFinite(ringRatio)) return "";
  const safeCx = Number.isFinite(centerX) ? centerX : 240;
  const safeCy = Number.isFinite(centerY) ? centerY : 192;
  const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 114;
  const clampedRatio = Math.max(0, Math.min(1, ringRatio));
  const coords: string[] = [];
  for (let i = 0; i < axisCount; i += 1) {
    const angleRad = -Math.PI / 2 + (i * 2 * Math.PI) / axisCount;
    const x = Math.round((safeCx + Math.cos(angleRad) * safeRadius * clampedRatio) * 10) / 10;
    const y = Math.round((safeCy + Math.sin(angleRad) * safeRadius * clampedRatio) * 10) / 10;
    coords.push(`${x},${y}`);
  }
  return coords.join(" ");
}

export function buildEcosystemRadarPolygon(points: readonly EcosystemRadarPoint[]): string {
  return points.map((pt) => `${pt.x},${pt.y}`).join(" ");
}
