import { parseReturnContext, type ReturnContext } from "@/shared/navigation/return-context";

export type ManualPlatformPresetId =
  | "naver-standard"
  | "naver-hi"
  | "kakao"
  | "global-webtoon"
  | "ridi";

export interface ManualPlatformSpecPreset {
  readonly id: ManualPlatformPresetId;
  readonly cliSlug: "naver" | "kakao" | "global" | "ridi";
  readonly label: { readonly ko: string; readonly en: string };
  readonly targetWidthPx: number;
  readonly sliceHeightPx: number;
  readonly maxSliceMegabytes: number;
  readonly maxTotalMegabytes: number;
  readonly recommendedFormat: string;
  readonly note: { readonly ko: string; readonly en: string };
}

export const MANUAL_PLATFORM_SPEC_PRESETS: readonly ManualPlatformSpecPreset[] = [
  {
    id: "naver-standard",
    cliSlug: "naver",
    label: { ko: "네이버 웹툰 (690px 표준)", en: "NAVER Webtoon (690px)" },
    targetWidthPx: 690,
    sliceHeightPx: 1280,
    maxSliceMegabytes: 2,
    maxTotalMegabytes: 20,
    recommendedFormat: "JPG / PNG",
    note: {
      ko: "가로 690px 고정 후 세로 1280px 단위로 분할하며, 장당 2MB·회차 합계 20MB 안쪽이 안전해요.",
      en: "Scales width to 690px and slices every 1280px; keep under 2MB per slice and 20MB total.",
    },
  },
  {
    id: "naver-hi",
    cliSlug: "naver",
    label: { ko: "네이버 웹툰 (800px 고해상도)", en: "NAVER Webtoon (800px HD)" },
    targetWidthPx: 800,
    sliceHeightPx: 1280,
    maxSliceMegabytes: 2,
    maxTotalMegabytes: 25,
    recommendedFormat: "JPG / WebP",
    note: {
      ko: "고밀도 채색 원고에 적합하며, 세밀한 그라데이션이 많다면 장당 2MB 초과 여부를 꼭 확인하세요.",
      en: "Great for detailed rendering; watch the 2MB per-slice ceiling on heavy gradients.",
    },
  },
  {
    id: "kakao",
    cliSlug: "kakao",
    label: { ko: "카카오웹툰 · 카카오페이지 (720px)", en: "Kakao Webtoon (720px)" },
    targetWidthPx: 720,
    sliceHeightPx: 1280,
    maxSliceMegabytes: 2,
    maxTotalMegabytes: 24,
    recommendedFormat: "JPG / PNG",
    note: {
      ko: "가로 720px 기준이며, 상하 스크롤 호흡이 빠른 액션·로맨스 컷 간 여백 확보가 중요해요.",
      en: "720px output width; leave generous vertical breathing room between fast-paced panels.",
    },
  },
  {
    id: "global-webtoon",
    cliSlug: "global",
    label: { ko: "WEBTOON Global (800×1280px)", en: "WEBTOON Global (800×1280px)" },
    targetWidthPx: 800,
    sliceHeightPx: 1280,
    maxSliceMegabytes: 2,
    maxTotalMegabytes: 20,
    recommendedFormat: "JPG / PNG",
    note: {
      ko: "영어권 등 다국어 식자 시 대사 길이가 길어지므로 말풍선 내부 여백을 20% 더 넉넉히 잡으세요.",
      en: "Translated dialogue runs longer; keep ~20% extra padding inside speech balloons.",
    },
  },
  {
    id: "ridi",
    cliSlug: "ridi",
    label: { ko: "리디 웹툰 (720px)", en: "RIDI Webtoon (720px)" },
    targetWidthPx: 720,
    sliceHeightPx: 1280,
    maxSliceMegabytes: 2.5,
    maxTotalMegabytes: 30,
    recommendedFormat: "JPG / PNG",
    note: {
      ko: "가로 720px 기준이며, 어두운 배경 컷의 컬러 밴딩이 보이지 않도록 내보낸 파일을 직접 열어 확인하세요.",
      en: "720px width; inspect dark scenes after export to avoid compression banding.",
    },
  },
];

export interface ManualCanvasWorkloadPreset {
  readonly id: string;
  readonly label: { readonly ko: string; readonly en: string };
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly panelCount: number;
}

export const MANUAL_CANVAS_WORKLOAD_PRESETS: readonly ManualCanvasWorkloadPreset[] = [
  {
    id: "short-12",
    label: { ko: "입문 단편 (12컷 · 1600×14000)", en: "Short 12-panel (1600×14000)" },
    canvasWidthPx: 1600,
    canvasHeightPx: 14000,
    panelCount: 12,
  },
  {
    id: "weekly-55",
    label: { ko: "주간 연재 표준 (55컷 · 1600×64000)", en: "Weekly 55-panel (1600×64000)" },
    canvasWidthPx: 1600,
    canvasHeightPx: 64000,
    panelCount: 55,
  },
  {
    id: "action-80",
    label: { ko: "대형 액션 회차 (80컷 · 2400×110000)", en: "Action 80-panel (2400×110000)" },
    canvasWidthPx: 2400,
    canvasHeightPx: 110000,
    panelCount: 80,
  },
];

export interface ManualExportSimulationInput {
  readonly presetId: ManualPlatformPresetId;
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly panelCount: number;
}

export interface ManualExportSimulationResult {
  readonly preset: ManualPlatformSpecPreset;
  readonly sanitizedCanvasWidthPx: number;
  readonly sanitizedCanvasHeightPx: number;
  readonly sanitizedPanelCount: number;
  readonly scaleRatio: number;
  readonly scalePercentText: string;
  readonly outputHeightPx: number;
  readonly estimatedSliceCount: number;
  readonly minCanvasDialogueFontPx: number;
  readonly recommendedCutGapCanvasPx: number;
  readonly avgOutputPerPanelPx: number;
  readonly totalBudgetWarning: boolean;
  readonly cliCommand: string;
}

const MOBILE_READER_VIEWPORT_WIDTH_PX = 375;
const MIN_READABLE_MOBILE_DIALOGUE_PX = 13;

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function simulateManualExportSpec(
  input: ManualExportSimulationInput,
): ManualExportSimulationResult {
  const preset =
    MANUAL_PLATFORM_SPEC_PRESETS.find((item) => item.id === input.presetId) ??
    MANUAL_PLATFORM_SPEC_PRESETS[0]!;
  const sanitizedCanvasWidthPx = clampInt(input.canvasWidthPx, 600, 8000, 1600);
  const sanitizedCanvasHeightPx = clampInt(input.canvasHeightPx, 1280, 400000, 64000);
  const sanitizedPanelCount = clampInt(input.panelCount, 1, 250, 55);

  const scaleRatio = preset.targetWidthPx / sanitizedCanvasWidthPx;
  const outputHeightPx = Math.max(1, Math.round(sanitizedCanvasHeightPx * scaleRatio));
  const estimatedSliceCount = Math.max(1, Math.ceil(outputHeightPx / preset.sliceHeightPx));

  // 휴대폰 375px 폭에서 최소 13px 글자 크기를 확보하기 위한 원본 캔버스 최소 글자 크기(px).
  const minCanvasDialogueFontPx = Math.max(
    14,
    Math.ceil((MIN_READABLE_MOBILE_DIALOGUE_PX / MOBILE_READER_VIEWPORT_WIDTH_PX) * sanitizedCanvasWidthPx),
  );

  // 모바일 1화면(약 660px 높이) 기준 약 22% 이상의 컷 간 호흡 여백을 원본 캔버스 px로 환산.
  const recommendedCutGapCanvasPx = Math.max(
    120,
    Math.round((150 / MOBILE_READER_VIEWPORT_WIDTH_PX) * sanitizedCanvasWidthPx),
  );
  const avgOutputPerPanelPx = Math.max(1, Math.round(outputHeightPx / sanitizedPanelCount));

  // 장당 약 0.42MB(고밀도 JPG/WebP 평균) 기준 회차 총 용량 예산 초과 위험 안내.
  const estimatedTotalMb = estimatedSliceCount * 0.42;
  const totalBudgetWarning = estimatedTotalMb > preset.maxTotalMegabytes;

  const cliCommand = `toonstudio slice ./episodes/ep01 --platform ${preset.cliSlug} --dry-run && toonstudio rights-check .`;

  return {
    preset,
    sanitizedCanvasWidthPx,
    sanitizedCanvasHeightPx,
    sanitizedPanelCount,
    scaleRatio,
    scalePercentText: `${(scaleRatio * 100).toFixed(1)}%`,
    outputHeightPx,
    estimatedSliceCount,
    minCanvasDialogueFontPx,
    recommendedCutGapCanvasPx,
    avgOutputPerPanelPx,
    totalBudgetWarning,
    cliCommand,
  };
}

export type ManualConceptDomain = "all" | "drawing" | "three" | "comic" | "output";

export interface ManualCrossToolConcept {
  readonly id: string;
  readonly domain: Exclude<ManualConceptDomain, "all">;
  readonly familiarTerm: { readonly ko: string; readonly en: string };
  readonly studioFeature: { readonly ko: string; readonly en: string };
  readonly shortcut: string;
  readonly articleId: string;
  readonly sectionAnchor?: string;
  readonly workspaceHref: string;
  readonly searchKeyword: string;
}

/**
 * 익숙한 작업 개념 용어로 ToonStudio 기능·단축키·매뉴얼을 즉시 찾는 변환표.
 * (네이밍 위생 정책 준수: 경쟁 제품 상표명 없이 순수 작업 개념 용어만 사용한다.)
 */
export const MANUAL_CROSS_TOOL_CONCEPTS: readonly ManualCrossToolConcept[] = [
  {
    id: "reference-fill",
    domain: "drawing",
    familiarTerm: { ko: "선화 참조 레이어 · 틈 닫기 채우기", en: "Reference layer & gap-close fill" },
    studioFeature: { ko: "선화 참조 지정 + 채우기(버킷) 틈 닫기·영역 확장", en: "Reference line layer + Fill gap close" },
    shortcut: "G",
    articleId: "selection-fill",
    sectionAnchor: "fill",
    workspaceHref: "/studio",
    searchKeyword: "참조 레이어",
  },
  {
    id: "clipping-alpha-lock",
    domain: "drawing",
    familiarTerm: { ko: "클리핑 마스크 · 투명 픽셀 잠금", en: "Clipping mask & alpha lock" },
    studioFeature: { ko: "하위 밑색 클리핑 · 솔로 모드 · 휴지통 복구", en: "Clip to base layer, solo mode & trash recovery" },
    shortcut: "B / E",
    articleId: "layers",
    sectionAnchor: "layer-workflow-boosters",
    workspaceHref: "/studio",
    searchKeyword: "솔로 모드",
  },
  {
    id: "color-drop-lasso",
    domain: "drawing",
    familiarTerm: { ko: "컬러 드롭 · 올가미 채우기 · 회전 박스 변형", en: "Color Drop, Lasso Fill & Oriented Transform" },
    studioFeature: { ko: "틈새 닫기 컬러 드롭 · 올가미 즉시 채우기 · 오브젝트 정렬 변형", en: "Gap-closing Color Drop, Lasso Fill & Oriented BBox" },
    shortcut: "G / V",
    articleId: "selection-fill",
    sectionAnchor: "gap-drop-lasso-oriented-box",
    workspaceHref: "/studio",
    searchKeyword: "컬러 드롭",
  },
  {
    id: "relief-hq-fx",
    domain: "drawing",
    familiarTerm: { ko: "입체 양각 · 재조명 · 비파괴 필터 비교", en: "Relief HQ, Relight & Split Comparison" },
    studioFeature: { ko: "Relief HQ·Directional Relight·Bloom·전후 분할 비교", en: "Relief HQ, Relight, Bloom & Split View" },
    shortcut: "F1 → 필터",
    articleId: "filters",
    sectionAnchor: "optical-and-nondestructive",
    workspaceHref: "/studio",
    searchKeyword: "Relief HQ",
  },
  {
    id: "smudge-wet-mix",
    domain: "drawing",
    familiarTerm: { ko: "색 섞기 · 물감 번짐 블렌딩", en: "Color smudge & wet pigment mix" },
    studioFeature: { ko: "혼색 브러시 · 젖은 안료 혼색 엔진", en: "Smudge & Wet Mix brush" },
    shortcut: "N / Shift+N",
    articleId: "brushes",
    sectionAnchor: "mix",
    workspaceHref: "/studio/brushes",
    searchKeyword: "혼색",
  },
  {
    id: "quick-mask-lasso",
    domain: "drawing",
    familiarTerm: { ko: "선택 영역 칠해서 편집 · 해제", en: "Paint selection mask & deselect" },
    studioFeature: { ko: "퀵 마스크 전환 · 픽셀 선택 즉시 해제", en: "Quick Mask toggle & pixel deselect" },
    shortcut: "Q / Ctrl·⌘+D",
    articleId: "selection-fill",
    sectionAnchor: "mask",
    workspaceHref: "/studio",
    searchKeyword: "퀵 마스크",
  },
  {
    id: "lt-line-extract",
    domain: "three",
    familiarTerm: { ko: "3D 배경 외곽선·음영 추출", en: "3D background line & tone extraction" },
    studioFeature: { ko: "공간 모델러 Live Ink 선화 추출 · 레이어 분리", en: "Spatial Modeler Live Ink extraction" },
    shortcut: "2 3D·소재·리서치",
    articleId: "background-3d",
    sectionAnchor: "line",
    workspaceHref: "/studio/bg3d",
    searchKeyword: "선화 추출",
  },
  {
    id: "skp-unit-snap",
    domain: "three",
    familiarTerm: { ko: "건축 파일(.skp) 단위 변환 · 축 고정 치수 입력", en: ".skp unit rescale & axis-locked measure" },
    studioFeature: { ko: "브라우저 내 GLB 변환 · 줄자 방향키 축 잠금", en: "In-browser .skp import & tape axis lock" },
    shortcut: "← ↑ → ↓",
    articleId: "background-3d",
    sectionAnchor: "sketchup",
    workspaceHref: "/studio/bg3d",
    searchKeyword: "skp",
  },
  {
    id: "vrm-pose-spring",
    domain: "three",
    familiarTerm: { ko: "3D 데생 인형 · 표정·머리카락 흔들림", en: "3D pose figure, expressions & hair physics" },
    studioFeature: { ko: "3D 캐릭터 작업실 · VRM 표정/스프링본 생성", en: "3D Character Studio & VRM generator" },
    shortcut: "F1 → 포즈",
    articleId: "character-3d",
    sectionAnchor: "vrm-generate",
    workspaceHref: "/studio/character",
    searchKeyword: "스프링본",
  },
  {
    id: "balloon-ocr-translate",
    domain: "comic",
    familiarTerm: { ko: "합쳐진 이미지 대사 추출 · 15초 다국어 더빙", en: "Flattened balloon OCR & 15s dubbing preview" },
    studioFeature: { ko: "온디바이스 ONNX 글자 인식 · ₩0 15초 더빙 미리듣기", en: "On-device ONNX OCR & ₩0 15s dub preview" },
    shortcut: "T / Space",
    articleId: "lettering",
    sectionAnchor: "ocr-localize",
    workspaceHref: "/studio/motion-webtoon",
    searchKeyword: "15초 미리듣기",
  },
  {
    id: "manuscript-colors-speech",
    domain: "output",
    familiarTerm: { ko: "색 통일 · 대사 말투", en: "Matching colors & speech style" },
    studioFeature: { ko: "원고에서 쓴 색과 붓 · 존댓말·반말 점검", en: "Colors and brushes in the manuscript & polite or casual speech check" },
    shortcut: "F1 → 색 맞추기",
    articleId: "ai-director",
    sectionAnchor: "style-habit-tone-automation",
    workspaceHref: "/studio/canvas",
    searchKeyword: "색 맞추기",
  },
  {
    id: "stamp-charm-bar",
    domain: "comic",
    familiarTerm: { ko: "자주 쓰는 효과음·집중선 빠른 도장 팔레트", en: "Quick SFX & speedline stamp dock" },
    studioFeature: { ko: "참 바(Charm Bar) 최대 24개 고정 · 연속 배치", en: "Charm Bar (up to 24 pinned assets)" },
    shortcut: "Enter / Space",
    articleId: "assets",
    sectionAnchor: "charm-bar",
    workspaceHref: "/studio",
    searchKeyword: "참 바",
  },
  {
    id: "opfs-checkpoint",
    domain: "output",
    familiarTerm: { ko: "강제 종료 복구 · 다중 탭 덮어쓰기 방지", en: "Crash recovery & multi-tab write lock" },
    studioFeature: { ko: "SQLite WASM + OPFS 정본 · 단일 리더 탭 보호", en: "SQLite WASM + OPFS single-leader lock" },
    shortcut: "Ctrl/⌘+S",
    articleId: "save-recovery",
    sectionAnchor: "save",
    workspaceHref: "/studio",
    searchKeyword: "OPFS",
  },
  {
    id: "slicer-rights-bom",
    domain: "output",
    familiarTerm: { ko: "연재처 컷 분할 · 폰트/3D 상업 저작권 검수", en: "Platform cut slicing & license preflight" },
    studioFeature: { ko: "플랫폼 슬라이서 · Rights BOM 상업 출고 검수", en: "Platform slicer & Rights BOM preflight" },
    shortcut: "5 출고·독자 발견",
    articleId: "export",
    sectionAnchor: "platform-slicer-rights-bom",
    workspaceHref: "/studio/publish",
    searchKeyword: "Rights BOM",
  },
];

/**
 * `/studio/manual`에 진입할 때 실려 온 `returnTo` 복귀 맥락을 검증한다.
 * 매뉴얼 내부 경로(`/studio/manual*`)로 되돌아가는 자기 참조는 배너에서 제외한다.
 */
export function resolveManualIncomingReturnContext(search: string): ReturnContext | null {
  const parsed = parseReturnContext(search);
  if (!parsed) return null;
  if (parsed.returnTo === "/studio/manual" || parsed.returnTo.startsWith("/studio/manual/")) {
    return null;
  }
  return parsed;
}

/** 매뉴얼 내부에서 다른 문서로 이동할 때도 원래 작업 화면 복귀 쿼리(`returnTo`, `intent`)를 유지한다. */
export function preserveManualReturnQuery(targetPath: string, currentSearch: string): string {
  const incoming = resolveManualIncomingReturnContext(currentSearch);
  if (!incoming) return targetPath;
  const hashIdx = targetPath.indexOf("#");
  const basePath = hashIdx >= 0 ? targetPath.slice(0, hashIdx) : targetPath;
  const hash = hashIdx >= 0 ? targetPath.slice(hashIdx) : "";
  const params = new URLSearchParams();
  params.set("returnTo", incoming.returnTo);
  params.set("intent", incoming.intent);
  if (incoming.stageId) params.set("stageId", incoming.stageId);
  if (incoming.projectId) params.set("projectId", incoming.projectId);
  if (incoming.episodeId) params.set("episodeId", incoming.episodeId);
  return `${basePath}?${params.toString()}${hash}`;
}

export type ManualFiveStageId =
  | "serial-plan"
  | "serial-stage"
  | "serial-draw"
  | "serial-review"
  | "serial-publish";

export interface ManualFiveStageSpec {
  readonly id: ManualFiveStageId;
  readonly stepNumber: "01" | "02" | "03" | "04" | "05";
  readonly domain: "character" | "3d" | "draw" | "market" | "collab";
  readonly title: { readonly ko: string; readonly en: string };
  readonly summary: { readonly ko: string; readonly en: string };
  readonly primaryHref: string;
  readonly primaryLabel: { readonly ko: string; readonly en: string };
  readonly secondaryHref?: string;
  readonly secondaryLabel?: { readonly ko: string; readonly en: string };
  readonly articleId: string;
  readonly sectionAnchor?: string;
  readonly shortcut: string;
  readonly searchKeyword: string;
  readonly highlights: readonly { readonly ko: string; readonly en: string }[];
  readonly checkLabel: { readonly ko: string; readonly en: string };
}

/**
 * 기획·콘티 → 3D·소재·리서치 → 작화·채색·식자 → 검수·연재 협업 → 출고·독자 발견으로 이어지는
 * 공개 5단계 제작 공정 정본 모델.
 */
export const MANUAL_FIVE_STAGE_FLOW: readonly ManualFiveStageSpec[] = Object.freeze([
  {
    id: "serial-plan",
    stepNumber: "01",
    domain: "character",
    title: { ko: "기획·콘티", en: "Plan & Storyboard" },
    summary: {
      ko: "장르 프리셋으로 시작해 컷별 구도 실루엣, 감정·긴장도 곡선, 세로 호흡 밀도를 먼저 시각화해요.",
      en: "Start with genre presets and visualize panel silhouettes, tension curves, and vertical pacing.",
    },
    primaryHref: "/create?intent=my-story",
    primaryLabel: { ko: "기획·콘티 열기", en: "Open story planner" },
    articleId: "episode-flow",
    sectionAnchor: "five-stage-serial-route",
    shortcut: "F1",
    searchKeyword: "5단계",
    highlights: [
      { ko: "구도 실루엣 SVG", en: "Framing silhouettes" },
      { ko: "감정·긴장도 곡선", en: "Tension curve" },
      { ko: "세로 호흡 밀도", en: "Scroll rhythm" },
    ],
    checkLabel: { ko: "이번 화 컷 호흡과 대사 자리를 콘티로 확정했어요", en: "Confirmed panel pacing and dialogue slots in storyboard" },
  },
  {
    id: "serial-stage",
    stepNumber: "02",
    domain: "3d",
    title: { ko: "3D·소재·리서치", en: "3D, Assets & Research" },
    summary: {
      ko: "소재와 참고 자료를 모으고, 통합 3D 무대에서 캐릭터·배경·소품을 나란히 배치해 구도를 고정해요.",
      en: "Fix balloon overlaps with readability QA and stage characters, sets, and 24 props together in 3D.",
    },
    primaryHref: "/studio/easy-comic",
    primaryLabel: { ko: "쉬운 컷 열기", en: "Open Easy Comic" },
    secondaryHref: "/studio/bg3d",
    secondaryLabel: { ko: "3D 무대 열기", en: "Open 3D Stage" },
    articleId: "background-3d",
    sectionAnchor: "unified-stage-and-24-props",
    shortcut: "← ↑ →",
    searchKeyword: "24종 소품",
    highlights: [
      { ko: "IK Pin · 좌우 대칭", en: "IK Pin & mirror" },
      { ko: "두상 페인트 · 얼굴 가이드", en: "Head paint & guide" },
      { ko: "Meshy 소품 24종", en: "24 verified props" },
    ],
    checkLabel: { ko: "컷 가독성 점검과 3D 무대 눈높이·소품 배치를 마쳤어요", en: "Passed cut readability QA and aligned 3D horizon & props" },
  },
  {
    id: "serial-draw",
    stepNumber: "03",
    domain: "draw",
    title: { ko: "작화·채색·식자", en: "Draw, Color & Lettering" },
    summary: {
      ko: "물리 브러시로 작화·채색하고 말풍선·대사를 넣어, 모바일 폭에서 읽히는지 확인해요.",
      en: "Draw and color with physical brushes, add bubbles and dialogue, and check that they read at phone width.",
    },
    primaryHref: "/studio",
    primaryLabel: { ko: "스튜디오 열기", en: "Open Studio" },
    secondaryHref: "/studio/brushes",
    secondaryLabel: { ko: "12대 브러시 열기", en: "Open 12 media" },
    articleId: "brushes",
    sectionAnchor: "wasm64-webgpu-engine",
    shortcut: "B / G",
    searchKeyword: "WASM64",
    highlights: [
      { ko: "12대 물리 브러시", en: "12 physical media" },
      { ko: "Relief HQ · 솔로 모드", en: "Relief HQ & solo" },
      { ko: "원고 색 맞추기 · 말투 점검", en: "Matching colors & speech check" },
    ],
    checkLabel: { ko: "선화·채색 레이어를 나누고 식자 가독성을 확인했어요", en: "Separated ink/color layers and checked lettering legibility" },
  },
  {
    id: "serial-review",
    stepNumber: "04",
    domain: "collab",
    title: { ko: "검수·연재 협업", en: "Review & Collaboration" },
    summary: {
      ko: "검토 요청과 수정 핀을 주고받고, 승인된 버전을 남긴 뒤 출고로 넘겨요.",
      en: "Exchange review requests and fix pins, keep the approved version, then hand off to publishing.",
    },
    primaryHref: "/production",
    primaryLabel: { ko: "연재 협업·검수 열기", en: "Open Review & Collaboration" },
    secondaryHref: "/studio/motion-webtoon",
    secondaryLabel: { ko: "모션·더빙 열기", en: "Open Motion & Dub" },
    articleId: "episode-flow",
    sectionAnchor: "five-stage-serial-route",
    shortcut: "F1",
    searchKeyword: "검수 승인",
    highlights: [
      { ko: "검토 요청·수정 핀", en: "Review requests & pins" },
      { ko: "승인 버전 보관", en: "Approved version kept" },
      { ko: "로그인 없는 외부 검토", en: "No-login external review" },
    ],
    checkLabel: { ko: "수정 핀을 해결하고 승인 버전을 보관했어요", en: "Resolved fix pins and kept the approved version" },
  },
  {
    id: "serial-publish",
    stepNumber: "05",
    domain: "market",
    title: { ko: "출고·독자 발견", en: "Publish & Discovery" },
    summary: {
      ko: "연재처 규격 분할과 Rights BOM 권리를 확인해 출고하고, 홍보 카드와 작품 찾기로 독자에게 닿아요.",
      en: "Run platform gutter slicing and Rights BOM commercial license clearance before final publish.",
    },
    primaryHref: "/studio/publish",
    primaryLabel: { ko: "출고 준비 열기", en: "Open Publishing" },
    secondaryHref: "/showcase/promo",
    secondaryLabel: { ko: "홍보 카드 열기", en: "Open Promo Cards" },
    articleId: "export",
    sectionAnchor: "platform-slicer-rights-bom",
    shortcut: "Ctrl/⌘+0",
    searchKeyword: "Rights BOM",
    highlights: [
      { ko: "네이버·카카오·글로벌", en: "Platform slicer" },
      { ko: "Rights BOM 0건 통과", en: "Rights BOM clear" },
      { ko: "OPFS 원본 분리 보관", en: "OPFS master backup" },
    ],
    checkLabel: { ko: "편집 원본 백업, 슬라이서 규격, Rights BOM 권리를 통과했어요", en: "Backed up master file, checked slices, and cleared Rights BOM" },
  },
]);
