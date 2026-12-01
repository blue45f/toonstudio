/**
 * 웹툰 1화 8단계 파이프라인 히트맵 & P2P 개인 GPU 3축 비교 정본 데이터.
 *
 * - 타사 도구 조합의 파일 왕복·단절 구간(handoff-gap)과 ToonStudio 단일 파이프라인을 정직하게 대조한다.
 * - 로컬 실행(현재 구현)과 WebRTC STUN + MLS/SFrame E2EE·월 기본 크레딧 안전핀(전환·확장 중/목표)을 분리한다.
 */

import type { BilingualText } from "./competitor-benchmark-data";
import type { EcosystemStatusKind } from "./ecosystem-benchmark-data";

export type PipelineCellState =
  | "current"
  | "in-progress"
  | "competitor-strength"
  | "handoff-gap";

export interface EpisodePipelineStage {
  readonly id: string;
  readonly order: number;
  readonly shortLabel: BilingualText;
  readonly label: BilingualText;
}

export interface PipelineMatrixRow {
  readonly id: string;
  readonly label: BilingualText;
  readonly isToonStudio?: boolean;
  readonly cells: Readonly<Record<string, { readonly state: PipelineCellState; readonly note: BilingualText }>>;
}

export interface P2pGpuComparisonEntry {
  readonly id: string;
  readonly name: BilingualText;
  readonly status: EcosystemStatusKind;
  readonly securityScore: number;
  readonly dataEfficiencyScore: number;
  readonly costPredictabilityScore: number;
  readonly securityNote: BilingualText;
  readonly transportNote: BilingualText;
  readonly costNote: BilingualText;
}

const bi = (ko: string, en: string): BilingualText => ({ ko, en });
const pc = (state: PipelineCellState, ko: string, en: string) => ({ state, note: bi(ko, en) });

export const EPISODE_PIPELINE_STAGES: readonly EpisodePipelineStage[] = [
  { id: "plan", order: 1, shortLabel: bi("기획·콘티", "Plan"), label: bi("1. 기획·콘티", "1. Story & Boards") },
  { id: "stage3d", order: 2, shortLabel: bi("3D 배경·포즈", "3D Stage"), label: bi("2. 3D 배경·포즈", "2. 3D Sets & Poses") },
  { id: "draw", order: 3, shortLabel: bi("드로잉·채색", "Draw"), label: bi("3. 드로잉·채색", "3. Ink & Color") },
  { id: "letter", order: 4, shortLabel: bi("식자·말풍선", "Letter"), label: bi("4. 식자·말풍선", "4. Balloons & SFX") },
  { id: "review", order: 5, shortLabel: bi("핀 검수", "Pin QA"), label: bi("5. 핀 검수", "5. Spatial Pin QA") },
  { id: "office", order: 6, shortLabel: bi("가상 스튜디오", "2D Office"), label: bi("6. 2D 가상 스튜디오", "6. 2D Virtual Studio") },
  { id: "rights", order: 7, shortLabel: bi("AI·저작권", "AI & Rights"), label: bi("7. AI·저작권 보호", "7. AI & Rights Safety") },
  { id: "export", order: 8, shortLabel: bi("연재·출고", "Export"), label: bi("8. 연재·단행본·다국어", "8. Serial, Print & i18n") },
];

export const PIPELINE_HEATMAP_ROWS: readonly PipelineMatrixRow[] = [
  {
    id: "toonstudio",
    label: bi("ToonStudio (단일 파이프라인)", "ToonStudio (Single Pipeline)"),
    isToonStudio: true,
    cells: {
      plan: pc("current", "스토리바이블·대사 일괄·10단계 공정 내장", "Story bible, batch dialogue & 10-stage handoffs built in"),
      stage3d: pc("current", "OpenSKP·VRM 포즈·HLR 선화·광원 동기화", "OpenSKP, VRM poses, HLR lineart & light sync"),
      draw: pc("current", "KM7 7밴드 분광·502종 브러시(물리 수채 확장 중)", "KM7 7-band spectral & 502 brushes (fluid expanding)"),
      letter: pc("current", "세로 안전선·말풍선·다국어 번역 메모리", "Vertical safe guides, balloons & translation memory"),
      review: pc("current", "원고 좌표 직결 핀 검수·승인 전후 비교", "Canvas-coordinate review pins & approved cut diffs"),
      office: pc("in-progress", "2D 공간 캠퍼스 구현 · 대규모 팀 상주 실증 확대 중", "2D spatial campus live; scaling large-team sessions"),
      rights: pc("current", "비학습 로컬 AI 보조 + 출고 전 Rights BOM 검증", "Zero-training local assist + fail-closed Rights BOM"),
      export: pc("current", "플랫폼 슬라이스·다국어 팩(단행본 CMYK는 PS 공존)", "Platform slices & i18n packs (CMYK print via PS)"),
    },
  },
  {
    id: "csp-row",
    label: bi("Clip Studio Paint", "Clip Studio Paint"),
    cells: {
      plan: pc("in-progress", "EX 스토리 에디터(인물·설정집 DB는 별도)", "EX Story Editor (separate lore DB)"),
      stage3d: pc("competitor-strength", "3D 데생인형·EX LT 선화 변환 강점", "Strong 3D mannequins & EX LT extraction"),
      draw: pc("competitor-strength", "웹툰 벡터 선화·ASSETS 브러시 업계 표준", "Industry-standard comic lineart & ASSETS"),
      letter: pc("competitor-strength", "말풍선·세로 미리보기(번역 메모리는 별도)", "Polished balloons & preview (manual i18n)"),
      review: pc("handoff-gap", "외부 검수 사이트 업로드·캡처 왕복 필요", "Requires external upload & screenshot round-trips"),
      office: pc("handoff-gap", "가상 스튜디오 미내장(외부 화상/메신저 전환)", "No virtual studio; switch to external chat/video"),
      rights: pc("handoff-gap", "생성형 AI 배제 신뢰 · 소재 BOM 자동 검증 없음", "No generative AI; manual commercial rights audit"),
      export: pc("competitor-strength", "웹툰 일괄 분할·인쇄 내보내기 완성도 높음", "Mature slice and print export pipeline"),
    },
  },
  {
    id: "blender-skp-row",
    label: bi("Blender + SketchUp + ACON3D", "Blender + SketchUp + ACON3D"),
    cells: {
      plan: pc("handoff-gap", "기획·대본 도구 분리(별도 문서 작성)", "Separate planning and script docs"),
      stage3d: pc("competitor-strength", "최고 수준 3D 배경·`.skp`·상업 배경 카탈로그", "Peak 3D modeling, `.skp` & background catalog"),
      draw: pc("handoff-gap", "PNG/선화 렌더 후 2D 작화 앱으로 파일 왕복", "Render PNGs and transfer to external 2D apps"),
      letter: pc("handoff-gap", "웹툰 세로 말풍선 식자 미지원", "No vertical webtoon lettering"),
      review: pc("handoff-gap", "구도 수정마다 3D 재렌더·채팅 재전송", "Re-render & re-upload on every angle revision"),
      office: pc("handoff-gap", "2D 가상 오피스 미지원", "No 2D virtual office"),
      rights: pc("in-progress", "에셋 마켓 구매 내역 존재 · 원고 자동 대조 없음", "Store receipts exist; no episode-level auto audit"),
      export: pc("handoff-gap", "2D 출고 툴로 다시 합쳐 최종 슬라이스", "Must reassemble in 2D app for final slices"),
    },
  },
  {
    id: "webtoon-saas-row",
    label: bi("PLOTR + CRECO + Tooning", "PLOTR + CRECO + Tooning"),
    cells: {
      plan: pc("competitor-strength", "웹툰 특화 플롯·시놉시스 기획 편의성", "Purpose-built webtoon plot & outline UX"),
      stage3d: pc("in-progress", "템플릿 3D 조합(정밀 CAD·대용량 SKP 제한)", "Template 3D assembly (limited custom CAD/SKP)"),
      draw: pc("handoff-gap", "프로 선화·분광 채색은 데스크톱 앱으로 이탈", "Pro lineart & spectral paint require desktop exit"),
      letter: pc("in-progress", "간편 컷 식자 지원(다국어 레이어 왕복 제한)", "Quick template lettering (limited pro i18n)"),
      review: pc("competitor-strength", "에이전시 PD 버전 비교·좌표 핀 검수 강점", "Strong agency PD version diff & pin review"),
      office: pc("handoff-gap", "가상 오피스 상주 협업은 별도 툴 사용", "Requires separate virtual office tool"),
      rights: pc("handoff-gap", "생성형 AI 활용 시 상업 권리 소명 수동 확인", "Manual copyright verification on generated art"),
      export: pc("handoff-gap", "최종 고해상도·단행본 출고는 외부 툴 전환", "High-res & print export returns to desktop apps"),
    },
  },
  {
    id: "office-collab-row",
    label: bi("Gather / ZEP + Figma + Notion", "Gather / ZEP + Figma + Notion"),
    cells: {
      plan: pc("competitor-strength", "Notion 위키·DB 기획 및 일정 관리 최강", "Top wiki, database and schedule management"),
      stage3d: pc("handoff-gap", "웹툰 3D 배경 스테이징·선화 추출 불가", "No webtoon 3D set staging or line extraction"),
      draw: pc("handoff-gap", "필압 래스터·분광 채색 엔진 부재", "No pressure raster or spectral pigment engine"),
      letter: pc("handoff-gap", "세로 웹툰 식자·효과음 전용 도구 부재", "No vertical webtoon lettering or SFX pipeline"),
      review: pc("competitor-strength", "Figma 캔버스 코멘트 핀·실시간 커서 성숙", "Mature Figma canvas pins and multiplayer cursors"),
      office: pc("competitor-strength", "Gather·ZEP 대규모 2D 가상 오피스 인프라", "Proven Gather/ZEP large-scale 2D virtual offices"),
      rights: pc("handoff-gap", "소재 상업 라이선스 자동 검증 기능 없음", "No automated commercial asset rights BOM"),
      export: pc("handoff-gap", "웹툰 플랫폼 규격 슬라이스 출고 미지원", "No webtoon vertical platform slice bundler"),
    },
  },
];

export const P2P_GPU_COMPARISON_ENTRIES: readonly P2pGpuComparisonEntry[] = [
  {
    id: "crowdrender",
    name: bi("Blender CrowdRender", "Blender CrowdRender"),
    status: "competitor-strength",
    securityScore: 78,
    dataEfficiencyScore: 72,
    costPredictabilityScore: 84,
    securityNote: bi("본인 소유 LAN/프라이빗 노드 중심(설치 관리 필요)", "Owned LAN/private nodes; manual node administration"),
    transportNote: bi("Blender `.blend` 씬 동기화 + 프레임 타일 분배", "Syncs `.blend` scenes and splits frame tiles"),
    costNote: bi("하드웨어 보유 시 클라우드 GPU 과금 낮음(애드온 멤버십 별도)", "Low cloud spend on owned GPUs (separate add-on membership)"),
  },
  {
    id: "sheepit",
    name: bi("SheepIt Render Farm", "SheepIt Render Farm"),
    status: "competitor-strength",
    securityScore: 24,
    dataEfficiencyScore: 68,
    costPredictabilityScore: 90,
    securityNote: bi("제3자 커뮤니티 워커 배포 구조 — NDA 미공개 원고 부적합", "Third-party volunteer workers — unsuitable for NDA episodes"),
    transportNote: bi("압축 프로젝트 패키지와 프레임 단위 렌더 결과 교환", "Exchanges compressed project packs and rendered frames"),
    costNote: bi("품앗이 포인트 기반 현금 비용 ₩0(대기열 변동 있음)", "Volunteer point exchange with zero cash fee (variable queue)"),
  },
  {
    id: "moonlight-web",
    name: bi("Sunshine + MoonlightWeb", "Sunshine + MoonlightWeb"),
    status: "competitor-strength",
    securityScore: 82,
    dataEfficiencyScore: 44,
    costPredictabilityScore: 88,
    securityNote: bi("개인 호스트 직접 소유·TLS/PIN 페어링(원격 포트/VPN 관리)", "Self-hosted ownership with PIN pairing (needs network setup)"),
    transportNote: bi("화면 전체 픽셀 영상 스트림 전송(구조화 레이어·타일 불가)", "Full-screen pixel video stream (no structured layer/tile sync)"),
    costNote: bi("오픈소스 무료(전력·네트워크 외 추가 라이선스 비용 없음)", "Free open-source (electricity & bandwidth only)"),
  },
  {
    id: "central-cloud-gpu",
    name: bi("중앙 클라우드 GPU 팜", "Central Cloud GPU Farm"),
    status: "competitor-strength",
    securityScore: 68,
    dataEfficiencyScore: 54,
    costPredictabilityScore: 32,
    securityNote: bi("중앙 서버에 원고 업로드 필요(클라우드 약관·보관 정책 의존)", "Uploads source artwork to third-party cloud GPU servers"),
    transportNote: bi("대용량 프로젝트 업로드 후 완료 프레임 일괄 다운로드", "Full-project upload followed by batch frame downloads"),
    costNote: bi("GPU 시간·트래픽 종량 과금으로 마감 주간 비용 급증 위험", "Metered GPU-hour & egress bills spike sharply before deadlines"),
  },
  {
    id: "toonstudio-p2p",
    name: bi("ToonStudio 로컬 + P2P 홈 GPU", "ToonStudio Local + P2P Home GPU"),
    status: "target",
    securityScore: 95,
    dataEfficiencyScore: 92,
    costPredictabilityScore: 90,
    securityNote: bi("로컬 OPFS 정본(현재 구현) + 본인 기기 간 WebRTC STUN·MLS/SFrame E2EE(향후 목표)", "Local OPFS authority (Current) + owned-device WebRTC STUN & MLS/SFrame E2EE (Target)"),
    transportNote: bi("픽셀 영상 대신 64 KB FastCDC 타일·레이어 패스 차분 전송(향후 목표)", "Structured 64 KB FastCDC tile & layer-pass diffs instead of raw video (Target)"),
    costNote: bi("브라우저 로컬 연산 기본(현재 구현) + 클라우드 초과 청구 막는 월 기본 크레딧 안전핀(향후 목표)", "Browser local compute first (Current) + monthly base-credit safety cap preventing surprise bills (Target)"),
  },
];
