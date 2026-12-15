/**
 * 웹툰 현업 작가·종사자 친화 공정 가이드, 개발→현업 용어 1:1 번역 사전,
 * 4대 직군별 진입 액션 매핑, .psd / .skp (+ .psb / .clip) 왕복 체크리스트.
 *
 * - 7단계 실무 공정: 글콘티 → 그림콘티 → 3D 스케치/배경(.skp/.glb) → 펜선 → 밑색·셀명암 → 효과·식자 → 플랫폼 분할(.psd/.png)
 * - 4대 직군: 글/콘티 · 3D배경 어시 · 선화/채색 어시 · PD/감독
 * - Team Research 실측 반영: Rust 64비트 PSB 코덱 커널과 현재 브라우저 .psd(v1)/.clip 실가져오기 경계를 투명하게 안내
 */

import type { KeymapSkinId } from "./studio-keymap-presets";

export const WEBTOON_PIPELINE_STAGE_IDS = [
  "script-conti",
  "thumbnail-conti",
  "background-sketch-3d",
  "lineart-ink",
  "flat-cel-shading",
  "fx-lettering",
  "platform-slice-export",
] as const;

export type WebtoonPipelineStageId = (typeof WEBTOON_PIPELINE_STAGE_IDS)[number];

export const WEBTOON_PRO_ROLE_IDS = [
  "story-conti",
  "bg3d-assistant",
  "ink-color-assistant",
  "pd-director",
] as const;

export type WebtoonProRoleId = (typeof WEBTOON_PRO_ROLE_IDS)[number];

export interface WebtoonPipelineStage {
  readonly id: WebtoonPipelineStageId;
  readonly stepNumber: number;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly artifactHintKo: string;
  readonly studioToolNameKo: string;
  readonly summaryKo: string;
  readonly quickTargetAction:
    | "montage"
    | "animatic"
    | "bg3d"
    | "ink"
    | "shading"
    | "fx"
    | "export";
}

export interface WebtoonProRoleGuide {
  readonly id: WebtoonProRoleId;
  readonly roleTitleKo: string;
  readonly roleTitleEn: string;
  readonly primaryPipelineStages: readonly WebtoonPipelineStageId[];
  readonly recommendedKeymapSkin: KeymapSkinId;
  readonly summaryKo: string;
  readonly primaryActions: readonly {
    readonly id: string;
    readonly labelKo: string;
    readonly studioSurfaceKo: string;
    readonly actionKind: "montage" | "directing-fx" | "keymap" | "roundtrip" | "animatic";
  }[];
  readonly handoffChecklistKo: readonly string[];
}

export type GlossaryCategory = "directing" | "layer-paint" | "3d-stage" | "file-interop";

export interface WebtoonProGlossaryEntry {
  readonly id: string;
  readonly devTerm: string;
  readonly proTermKo: string;
  readonly category: GlossaryCategory;
  readonly pipelineStageId: WebtoonPipelineStageId;
  readonly explanationKo: string;
  readonly proTipKo: string;
}

export type RoundtripFormatGroup = "psd-roundtrip" | "skp-roundtrip";

export interface RoundtripChecklistItem {
  readonly id: string;
  readonly group: RoundtripFormatGroup;
  readonly titleKo: string;
  readonly detailKo: string;
  readonly requiredForSafeHandoff: boolean;
}

export interface FormatInterchangeBridgeSpec {
  readonly extension: ".psd" | ".psb" | ".skp" | ".clip";
  readonly statusKind: "supported" | "preflight-only" | "convert-recommended";
  readonly badgeKo: string;
  readonly currentBehaviorKo: string;
  readonly recommendedFlowKo: string;
}

export const WEBTOON_PIPELINE_STAGES: readonly WebtoonPipelineStage[] = Object.freeze([
  Object.freeze({
    id: "script-conti",
    stepNumber: 1,
    labelKo: "글콘티",
    labelEn: "Script & Beat Sheet",
    artifactHintKo: "회차 대사 · 지문 · 컷 감정선 메모",
    studioToolNameKo: "페이지 메모 · 대사 시트",
    summaryKo: "회차 전체의 장면 호흡과 대사 리듬을 페이지 이름·연출 노트에 적어 뼈대를 잡아요.",
    quickTargetAction: "montage",
  }),
  Object.freeze({
    id: "thumbnail-conti",
    stepNumber: 2,
    labelKo: "그림콘티",
    labelEn: "Thumbnail Storyboard",
    artifactHintKo: "세로스크롤 컷 배치 · 3컷 몽타주 · 말풍선 동선",
    studioToolNameKo: "시네마틱 3컷 몽타주 · 애니매틱",
    summaryKo: "모바일 390px 시야에서 Z자 시선 유도선과 80~420px 스크롤 여백 간격을 잡아요.",
    quickTargetAction: "animatic",
  }),
  Object.freeze({
    id: "background-sketch-3d",
    stepNumber: 3,
    labelKo: "3D 스케치/배경(.skp/.glb)",
    labelEn: "3D Stage & Camera Sketch",
    artifactHintKo: ".glb 무대 · SketchUp 변환 · 투시 가이드 · 3D 포즈",
    studioToolNameKo: "장면 도우미 · VRM 캐릭터 작업실",
    summaryKo: "SketchUp 배경은 .glb 또는 은선 PNG로 내보내 카메라 화각(mm)과 인체 투시를 맞춰요.",
    quickTargetAction: "bg3d",
  }),
  Object.freeze({
    id: "lineart-ink",
    stepNumber: 4,
    labelKo: "펜선",
    labelEn: "Line Art & Inking",
    artifactHintKo: "G펜 강약 · 컷 밖 돌출 마스크 · 투명색 지우기",
    studioToolNameKo: "펜 레이어 · CSP 호환 키맵(P/C)",
    summaryKo: "익숙한 P 펜과 C 투명색 전환, H 좌우 반전으로 인물과 컷 경계 돌출 선화를 따요.",
    quickTargetAction: "ink",
  }),
  Object.freeze({
    id: "flat-cel-shading",
    stepNumber: 5,
    labelKo: "밑색·셀명암",
    labelEn: "Flats & Cel Shading",
    artifactHintKo: "올가미 채우기 · 클리핑 마스크 · 곱하기 1~2단 명암",
    studioToolNameKo: "클리핑 마스크 · 출판 망점 톤",
    summaryKo: "밑색 레이어 위에 클리핑으로 그림자를 얹고, 필요 시 컬러를 흑백 망점 톤으로 바로 확인해요.",
    quickTargetAction: "shading",
  }),
  Object.freeze({
    id: "fx-lettering",
    stepNumber: 6,
    labelKo: "효과·식자",
    labelEn: "Effects & Lettering",
    artifactHintKo: "집중선 · 속도선 · 만화 감정 기호 12종 · 말풍선",
    studioToolNameKo: "만화 연출 킷 · 감정 기호 · 효과선",
    summaryKo: "캐릭터 표정 옆 땀·화남·반짝임 기호와 집중선을 얹고 말풍선 꼬리 위치를 마감해요.",
    quickTargetAction: "fx",
  }),
  Object.freeze({
    id: "platform-slice-export",
    stepNumber: 7,
    labelKo: "플랫폼 분할(.psd/.png)",
    labelEn: "Platform Slice & Export",
    artifactHintKo: "가로 690~1600px 세로 분할 · 레이어 .psd 보관",
    studioToolNameKo: "원고 내보내기 · PSD/SKP 왕복 점검",
    summaryKo: "연재 플랫폼 규격에 맞춰 세로 분할 PNG를 뽑고, 어시/PD 인계용 .psd 레이어 호환을 확인해요.",
    quickTargetAction: "export",
  }),
]);

const makeRoleGuide = (guide: WebtoonProRoleGuide): WebtoonProRoleGuide =>
  Object.freeze({
    ...guide,
    primaryPipelineStages: Object.freeze([...guide.primaryPipelineStages]),
    primaryActions: Object.freeze([...guide.primaryActions]),
    handoffChecklistKo: Object.freeze([...guide.handoffChecklistKo]),
  });

export const WEBTOON_PRO_ROLE_GUIDES: readonly WebtoonProRoleGuide[] = Object.freeze([
  makeRoleGuide({
    id: "story-conti",
    roleTitleKo: "글/콘티",
    roleTitleEn: "Story & Continuity Artist",
    primaryPipelineStages: ["script-conti", "thumbnail-conti"],
    recommendedKeymapSkin: "studio-default",
    summaryKo: "컷 수, 말풍선 위치, 세로 여백 리듬을 3컷 몽타주와 애니매틱으로 가장 먼저 검증해요.",
    primaryActions: [
      {
        id: "open-montage-generator",
        labelKo: "3컷 시네마틱 몽타주 배치",
        studioSurfaceKo: "연출 킷 ▸ 3컷 몽타주 탭",
        actionKind: "montage",
      },
      {
        id: "open-animatic-rhythm",
        labelKo: "스크롤 타임라인 카메라·타이밍",
        studioSurfaceKo: "스토리보드 애니매틱 패널",
        actionKind: "animatic",
      },
    ],
    handoffChecklistKo: [
      "모바일 390px 기준 컷 사이 여백 80~420px 확인",
      "각 컷 페이지 메모에 카메라 화각과 대사 톤 기록",
    ],
  }),
  makeRoleGuide({
    id: "bg3d-assistant",
    roleTitleKo: "3D배경 어시",
    roleTitleEn: "3D Background Assistant",
    primaryPipelineStages: ["background-sketch-3d", "platform-slice-export"],
    recommendedKeymapSkin: "studio-default",
    summaryKo: ".skp 배경의 화각과 아이레벨을 3D 스테이지·투시선과 맞춰 선화 어시에게 정확히 넘겨요.",
    primaryActions: [
      {
        id: "open-skp-roundtrip",
        labelKo: ".skp → .glb 변환·화각 체크",
        studioSurfaceKo: "현업 온보딩 ▸ SKP 왕복 점검",
        actionKind: "roundtrip",
      },
      {
        id: "open-breakout-camera",
        labelKo: "전경/배경 컷 돌출 경계 설계",
        studioSurfaceKo: "연출 킷 ▸ 컷 돌출 탭",
        actionKind: "directing-fx",
      },
    ],
    handoffChecklistKo: [
      "SketchUp 단면 뒤집힘 제거 후 1m 축척 .glb 또는 은선 PNG 분리",
      "인물 눈높이(1.5~1.6m)와 초점거리(24/50/85mm) 메모 공유",
    ],
  }),
  makeRoleGuide({
    id: "ink-color-assistant",
    roleTitleKo: "선화/채색 어시",
    roleTitleEn: "Inking & Coloring Assistant",
    primaryPipelineStages: ["lineart-ink", "flat-cel-shading", "fx-lettering"],
    recommendedKeymapSkin: "comic-paint-compat",
    summaryKo: "CSP(P/C/J) 또는 PS(B/G/Shift+H) 단축키로 즉시 전환해 선화·밑색·감정 기호·망점을 마감해요.",
    primaryActions: [
      {
        id: "apply-csp-keymap",
        labelKo: "CSP/PS 단축키 스킨 즉시 전환",
        studioSurfaceKo: "현업 온보딩 ▸ 단축키 호환 스킨",
        actionKind: "keymap",
      },
      {
        id: "apply-symbols-halftone",
        labelKo: "만화 감정 기호 · 흑백 망점 적용",
        studioSurfaceKo: "연출 킷 ▸ 만화 기호 · 망점 탭",
        actionKind: "directing-fx",
      },
    ],
    handoffChecklistKo: [
      "RGB 8비트 · 표준 합성 모드(보통/곱하기/스크린/오버레이) 확인",
      "30,000px 초과 세로 원고는 .psd 구간 분할 저장",
    ],
  }),
  makeRoleGuide({
    id: "pd-director",
    roleTitleKo: "PD/감독",
    roleTitleEn: "Webtoon PD / Director",
    primaryPipelineStages: ["thumbnail-conti", "fx-lettering", "platform-slice-export"],
    recommendedKeymapSkin: "raster-photo-compat",
    summaryKo: "회차 템포, 대사 가독성, 390px 모바일 여백, 파일 호환 리스크를 한눈에 검수해요.",
    primaryActions: [
      {
        id: "review-animatic-flow",
        labelKo: "회차 연출 템포 · 시선 흐름 검수",
        studioSurfaceKo: "스토리보드 애니매틱 + 3컷 프리뷰",
        actionKind: "animatic",
      },
      {
        id: "inspect-handoff-checklist",
        labelKo: "PSD·PSB·CLIP·SKP 납품 무결성 점검",
        studioSurfaceKo: "현업 온보딩 ▸ 왕복 체크리스트",
        actionKind: "roundtrip",
      },
    ],
    handoffChecklistKo: [
      "원본 보존(.psd)과 플랫폼 제출용 분할 PNG 세트가 모두 준비됐는지 확인",
      "엔진 예시 실험과 실제 원고 반영 도구를 혼동하지 않도록 체크리스트 마감",
    ],
  }),
]);

export const WEBTOON_PRO_TERM_TRANSLATIONS: readonly WebtoonProGlossaryEntry[] = Object.freeze([
  Object.freeze({
    id: "term-viewport-chrome",
    devTerm: "Viewport / Canvas Chrome",
    proTermKo: "작업 화면 · 원고지 캔버스",
    category: "directing",
    pipelineStageId: "lineart-ink",
    explanationKo: "실제로 그림을 그리는 캔버스 영역(`82%` 이상 확보)과 바깥 도구 메뉴를 가리켜요.",
    proTipKo: "백틱(`) 키를 누르면 도구 막대를 잠시 숨기고 원고 전체 흐름을 볼 수 있어요.",
  }),
  Object.freeze({
    id: "term-procedural-action-fx",
    devTerm: "Procedural ActionFX",
    proTermKo: "집중선 · 속도선 · 감정 효과 레이어",
    category: "directing",
    pipelineStageId: "fx-lettering",
    explanationKo: "시드·밀도·각도 슬라이더로 매번 다시 그리지 않고 생성하는 벡터 만화 효과예요.",
    proTipKo: "SVG로 내보내 선화·효과 레이어에 바로 얹거나 컷 경계 안에 클리핑해 써요.",
  }),
  Object.freeze({
    id: "term-animatic-segment",
    devTerm: "Animatic Segment / Keyframe",
    proTermKo: "스크롤 콘티 컷 · 카메라 줌·팬 연출",
    category: "directing",
    pipelineStageId: "thumbnail-conti",
    explanationKo: "정지 컷에 체류 시간(ms), 줌인/줌아웃, 다음 컷 전환 타이밍을 붙인 콘티 단위예요.",
    proTipKo: "3컷 몽타주에서 '애니매틱에 3컷 추가'를 누르면 바로 타임라인 컷으로 들어가요.",
  }),
  Object.freeze({
    id: "term-gutter-margin",
    devTerm: "Gutter / Vertical Margin",
    proTermKo: "컷 사이 여백 (모바일 스크롤 호흡 간격)",
    category: "directing",
    pipelineStageId: "thumbnail-conti",
    explanationKo: "스마트폰 390px 화면에서 독자가 엄지로 스크롤하며 느끼는 시간·긴장감 간격이에요.",
    proTipKo: "빠른 액션 타격은 80~140px, 여운·회상·엔딩 전에는 240~420px 여백이 효과적이에요.",
  }),
  Object.freeze({
    id: "term-breakout-bounds",
    devTerm: "Breakout Bounds Clipping",
    proTermKo: "컷 밖 돌출 마스킹 (프레임 뚫기)",
    category: "directing",
    pipelineStageId: "lineart-ink",
    explanationKo: "배경/효과선은 컷 네모 안에 가두고, 인물 머리·무기·말풍선만 컷 선 밖으로 꺼내는 규칙이에요.",
    proTipKo: "컷 테두리 레이어보다 전경 캐릭터를 위 레이어(Z-order)로 두면 깔끔하게 분리돼요.",
  }),
  Object.freeze({
    id: "term-halftone-screentone",
    devTerm: "Halftone Screentone (LPI)",
    proTermKo: "출판 만화 망점 톤 (선 수 · 농도)",
    category: "layer-paint",
    pipelineStageId: "flat-cel-shading",
    explanationKo: "컬러 채색이나 명암을 인쇄용 흑백 망점(300DPI 기준 LPI·각도·원형/선형 도트)으로 바꾸는 기능이에요.",
    proTipKo: "인물 그림자는 60LPI 22%, 강렬한 회상·야간 배경은 45~55LPI 선형/노이즈가 잘 읽혀요.",
  }),
  Object.freeze({
    id: "term-clipping-mask",
    devTerm: "Clipping Mask / Alpha Lock",
    proTermKo: "밑색 안쪽 칠하기 (클리핑 · 투명 픽셀 잠금)",
    category: "layer-paint",
    pipelineStageId: "flat-cel-shading",
    explanationKo: "아래 레이어에 칠한 실루엣 바깥으로 붓이 삐져나가지 않게 막아 셀 명암을 빠르게 칠해요.",
    proTipKo: "선화 아래 밑색 그룹 위에 '클리핑' 명암 레이어를 1~2단만 얹으면 어시 전달이 쉬워져요.",
  }),
  Object.freeze({
    id: "term-page-meta",
    devTerm: "PageMeta (name / note)",
    proTermKo: "컷 번호 · 연출 및 대사 메모",
    category: "directing",
    pipelineStageId: "script-conti",
    explanationKo: "각 원고 페이지에 붙는 제목과 연출 메모 데이터로, 그림콘티·PD 검수 시 함께 전달돼요.",
    proTipKo: "3컷 몽타주의 화각·여백 정보도 페이지 메모 규격(최대 160자)으로 자동 정리할 수 있어요.",
  }),
  Object.freeze({
    id: "term-vrm-glb-skp",
    devTerm: "VRM Rig / GLB Stage / SKP Proxy",
    proTermKo: "3D 포즈 인형 / 3D 배경 무대 / 스케치업 변환 파일",
    category: "3d-stage",
    pipelineStageId: "background-sketch-3d",
    explanationKo: "VRM은 관절이 움직이는 3D 인형, GLB는 웹에서 바로 도는 3D 배경, SKP는 스케치업 원본 파일이에요.",
    proTipKo: "SketchUp에서는 .glb(glTF) 또는 은선/그림자 분리 PNG로 내보내면 가장 가볍게 얹어져요.",
  }),
  Object.freeze({
    id: "term-psd-psb-clip",
    devTerm: "PSD / PSB (64-bit) / CLIP (.clip)",
    proTermKo: "포토샵 문서 / 대용량 PSB / 클립스튜디오 원고",
    category: "file-interop",
    pipelineStageId: "platform-slice-export",
    explanationKo: "PSD(최대 30,000px)는 브라우저 직접 가져오기를 지원하고, 64비트 PSB는 Rust 코덱 커널이 먼저 준비돼 있으며 브라우저 임포트는 분할 PSD를 권장해요.",
    proTipKo: "세로 30,000px가 넘는 긴 원고는 컷 묶음 .psd로 나누고, .clip 원고는 .psd로 내보낸 뒤 불러오세요(브러시 .sut는 직접 추천 지원).",
  }),
]);

export const ROUNDTRIP_CHECKLIST_ITEMS: readonly RoundtripChecklistItem[] = Object.freeze([
  Object.freeze({
    id: "psd-color-8bit",
    group: "psd-roundtrip",
    titleKo: "RGB 8비트 색상 모드 확인",
    detailKo: "16/32비트나 CMYK 문서는 가져오기 전에 RGB 8비트로 변환해야 색 틀어짐이 없어요.",
    requiredForSafeHandoff: true,
  }),
  Object.freeze({
    id: "psd-blend-compat",
    group: "psd-roundtrip",
    titleKo: "표준 블렌딩 모드(보통·곱하기·스크린·오버레이) 유지",
    detailKo: "특수 합성 효과나 조정 레이어는 래스터라이즈하거나 표준 모드로 정리해 두세요.",
    requiredForSafeHandoff: true,
  }),
  Object.freeze({
    id: "psd-height-limit",
    group: "psd-roundtrip",
    titleKo: "세로 30,000px 이하 확인 (초과 시 PSB 대신 .psd 분할)",
    detailKo: "현재 브라우저 임포터는 표준 .psd(최대 30,000px)를 안전하게 처리해요. 긴 스크롤 원고는 파트별로 나누세요.",
    requiredForSafeHandoff: true,
  }),
  Object.freeze({
    id: "psd-layer-naming",
    group: "psd-roundtrip",
    titleKo: "선화·밑색·명암·말풍선 레이어 폴더 구분",
    detailKo: "어시스턴트와 PD가 바로 알아볼 수 있게 역할별 레이어 이름을 맞춰 두세요.",
    requiredForSafeHandoff: false,
  }),
  Object.freeze({
    id: "skp-export-glb-or-png",
    group: "skp-roundtrip",
    titleKo: "SketchUp에서 .glb(glTF) 또는 고해상도 은선 PNG 내보내기",
    detailKo: ".skp 원본 파일은 웹 브라우저가 직접 열지 않고 .glb 표준이나 선화/음영 패스로 변환해 얹어요.",
    requiredForSafeHandoff: true,
  }),
  Object.freeze({
    id: "skp-camera-fov-match",
    group: "skp-roundtrip",
    titleKo: "초점거리(mm) · 아이레벨(1.5~1.6m) 기록 맞추기",
    detailKo: "광각(24mm) · 표준(50mm) · 망원(85mm) 화각을 3D 스테이지 카메라와 동일하게 맞춥니다.",
    requiredForSafeHandoff: true,
  }),
  Object.freeze({
    id: "skp-backface-cleanup",
    group: "skp-roundtrip",
    titleKo: "단면 뒤집힘(Backface) · 고폴리 소품 정리",
    detailKo: "뒤집힌 벽면 노멀을 바로잡아야 3D 스테이지와 은선 추출에서 면이 투명하게 뚫리지 않아요.",
    requiredForSafeHandoff: true,
  }),
  Object.freeze({
    id: "skp-line-shadow-split",
    group: "skp-roundtrip",
    titleKo: "은선(Line Art) · 그림자(Shadow) 패스 분리 확인",
    detailKo: "배경 선화와 톤 그림자를 따로 두면 캐릭터 컷 돌출과 망점 보정이 훨씬 편해져요.",
    requiredForSafeHandoff: false,
  }),
]);

export const FORMAT_INTERCHANGE_BRIDGES: readonly FormatInterchangeBridgeSpec[] = Object.freeze([
  Object.freeze({
    extension: ".psd",
    statusKind: "supported",
    badgeKo: "직접 가져오기·내보내기",
    currentBehaviorKo: "RGB 8비트 표준 PSD(최대 30,000px)의 레이어·불투명도·블렌딩 모드를 브라우저에서 직접 읽고 씁니다.",
    recommendedFlowKo: "어시스턴트·PD 간 최종 원고 레이어 왕복의 표준 포맷으로 사용하세요.",
  }),
  Object.freeze({
    extension: ".psb",
    statusKind: "preflight-only",
    badgeKo: "64비트 커널 준비 · 헤더 점검",
    currentBehaviorKo: "WASM 코어(`psd_psb_codec_kernel.rs`)에 64비트 PSB 코덱이 구현돼 있지만, 브라우저 임포터는 메모리 안전을 위해 .psb 직접 로드를 아직 차단하고 헤더 크기/비트 심도만 사전 진단해요.",
    recommendedFlowKo: "세로 30,000px 이하의 2~4파트 .psd로 분할 저장한 뒤 불러오면 레이어 손실 없이 안전하게 열립니다.",
  }),
  Object.freeze({
    extension: ".clip",
    statusKind: "convert-recommended",
    badgeKo: "브러시(.sut) 직접 · 원고(.clip) .psd 변환 권장",
    currentBehaviorKo: "포맷 게이트웨이(`parseClipVectorStrokeBlob`)와 .sut 브러시 추천은 연결돼 있으나, .clip 문서 레이어 전체를 브라우저에서 직접 열지는 않습니다.",
    recommendedFlowKo: "클립스튜디오에서 `파일 ▸ 복제를 저장 ▸ .psd`로 내보낸 뒤 불러오고, .sut 브러시는 단축키/소재 도우미에 바로 올리세요.",
  }),
  Object.freeze({
    extension: ".skp",
    statusKind: "convert-recommended",
    badgeKo: ".glb / 은선 PNG 변환 권장",
    currentBehaviorKo: "3D 스테이지는 표준 .glb/.gltf 및 은선/그림자 이미지 패스를 직접 렌더링합니다.",
    recommendedFlowKo: "SketchUp에서 .glb로 내보내 3D 배경 무대에 올리거나 은선 PNG를 컷 배경 레이어로 배치하세요.",
  }),
]);

export function translateDevTermToWebtoonPro(
  query: string,
  category?: GlossaryCategory | "all",
): readonly WebtoonProGlossaryEntry[] {
  const normalized = query.trim().toLowerCase();
  return WEBTOON_PRO_TERM_TRANSLATIONS.filter((entry) => {
    if (category && category !== "all" && entry.category !== category) {
      return false;
    }
    if (!normalized) return true;
    const haystack = [
      entry.devTerm,
      entry.proTermKo,
      entry.explanationKo,
      entry.proTipKo,
      entry.pipelineStageId,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function getWebtoonProRoleGuide(roleId: WebtoonProRoleId): WebtoonProRoleGuide {
  const found = WEBTOON_PRO_ROLE_GUIDES.find((item) => item.id === roleId);
  if (!found) {
    throw new RangeError(`등록되지 않은 웹툰 직군이에요: ${roleId}`);
  }
  return found;
}

export interface RoundtripChecklistProgress {
  readonly group: RoundtripFormatGroup;
  readonly totalCount: number;
  readonly checkedCount: number;
  readonly requiredTotalCount: number;
  readonly requiredCheckedCount: number;
  readonly isReadyForHandoff: boolean;
}

export function evaluateRoundtripChecklistProgress(
  group: RoundtripFormatGroup,
  checkedIds: ReadonlySet<string> | readonly string[],
): RoundtripChecklistProgress {
  const checked = checkedIds instanceof Set ? checkedIds : new Set(checkedIds);
  const items = ROUNDTRIP_CHECKLIST_ITEMS.filter((item) => item.group === group);
  const required = items.filter((item) => item.requiredForSafeHandoff);
  const checkedCount = items.filter((item) => checked.has(item.id)).length;
  const requiredCheckedCount = required.filter((item) => checked.has(item.id)).length;

  return {
    group,
    totalCount: items.length,
    checkedCount,
    requiredTotalCount: required.length,
    requiredCheckedCount,
    isReadyForHandoff: required.length > 0 && requiredCheckedCount === required.length,
  };
}

export interface PsbHeaderBridgePreview {
  readonly validSignature: boolean;
  readonly container: "psd" | "psb" | "unknown";
  readonly version: number;
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly bitsPerChannel: number;
  readonly splitPartRecommendation: number;
  readonly statusMessageKo: string;
}

/**
 * `ag-psd` 등 무거운 디코더를 로드하지 않고 26바이트 8BPS 헤더만으로
 * `.psd`(v1) / `.psb`(v2) 크기·비트 심도와 분할 권장 파트 수를 사전 점검한다.
 */
export function inspectPsbHeaderBridge(
  buffer: ArrayBuffer,
  fileName = "",
): PsbHeaderBridgePreview {
  if (buffer.byteLength < 26) {
    return {
      validSignature: false,
      container: "unknown",
      version: 0,
      width: 0,
      height: 0,
      channels: 0,
      bitsPerChannel: 0,
      splitPartRecommendation: 1,
      statusMessageKo: "헤더가 26바이트보다 짧아 파일 규격을 읽을 수 없어요.",
    };
  }
  const view = new DataView(buffer);
  const signature = view.getUint32(0, false);
  const version = view.getUint16(4, false);
  const channels = view.getUint16(12, false);
  const height = view.getUint32(14, false);
  const width = view.getUint32(18, false);
  const bitsPerChannel = view.getUint16(22, false);

  if (signature !== 0x38425053 || (version !== 1 && version !== 2)) {
    return {
      validSignature: false,
      container: "unknown",
      version,
      width: 0,
      height: 0,
      channels: 0,
      bitsPerChannel: 0,
      splitPartRecommendation: 1,
      statusMessageKo: "유효한 Photoshop 8BPS 헤더가 아니에요.",
    };
  }

  const container = version === 2 || /\.psb$/iu.test(fileName.trim()) ? "psb" : "psd";
  const maxDim = Math.max(width, height);
  const splitPartRecommendation = Math.max(1, Math.ceil(maxDim / 30_000));
  const statusMessageKo =
    container === "psb"
      ? `64비트 PSB 헤더(${width.toLocaleString("ko-KR")}×${height.toLocaleString("ko-KR")}px, ${bitsPerChannel}bit)를 확인했어요. 브라우저는 30,000px 이하 ${splitPartRecommendation}개 .psd로 분할해 불러오는 것을 권장해요.`
      : maxDim > 30_000
        ? `PSD 크기(${width.toLocaleString("ko-KR")}×${height.toLocaleString("ko-KR")}px)가 30,000px 안전 상한을 넘어 ${splitPartRecommendation}개 파트 분할을 권장해요.`
        : `표준 PSD(${width.toLocaleString("ko-KR")}×${height.toLocaleString("ko-KR")}px, ${bitsPerChannel}bit)로 바로 가져올 수 있어요.`;

  return {
    validSignature: true,
    container,
    version,
    width,
    height,
    channels,
    bitsPerChannel,
    splitPartRecommendation,
    statusMessageKo,
  };
}
