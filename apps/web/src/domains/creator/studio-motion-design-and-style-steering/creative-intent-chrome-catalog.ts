/**
 * ToonStudio 5대 모션 채널 상수 및 6대 창작 의도별 생성형 크롬 액션 카탈로그.
 *
 * - 원시 색상 없이 순수 OKLCH(바이올렛 270~320° 배제) 톤만 정의한다.
 * - 모든 액션은 44×44px 이상 터치·펜 히트 영역과 한글 평어 라벨을 기본값으로 사용한다.
 */

export type MotionChannelId =
  | "motion"
  | "spring-gesture"
  | "scroll-scrub"
  | "state-machine-vector"
  | "off-thread-compositor";

export type StudioCreativeIntent =
  | "sketch"
  | "ink"
  | "color"
  | "lettering"
  | "3d-stage"
  | "export-qc";

export type MotionInteractionKind =
  | "shared-layout-transition"
  | "canvas-pinch-rotate-fling"
  | "vertical-cut-scroll-scrub"
  | "brush-tip-micro-response"
  | "hud-compositor-glide";

export type DisplayRefreshRateHz = 60 | 90 | 120 | 144;

export type CompositorTier =
  | "full-120hz"
  | "balanced-60hz"
  | "lightweight-fallback"
  | "reduced-instant";

export type VectorMicroState = "idle" | "hover" | "press" | "drawing" | "settled";

export type StudioViewportBreakpoint =
  | "compact-mobile"
  | "tablet-studio"
  | "desktop-studio"
  | "ultrawide-studio";

export interface ChromeActionSpec {
  readonly id: string;
  readonly labelKo: string;
  readonly shortHintKo: string;
  readonly shortcut: string;
  readonly surface: "top-bar" | "side-rail" | "radial-drawer";
  readonly minHitPx: number;
  readonly priority: number;
  readonly motionChannel: MotionChannelId;
}

export interface CreativeIntentCatalogEntry {
  readonly intent: StudioCreativeIntent;
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly accentHueDeg: number;
  readonly accentOklch: string;
  readonly recommendedMotionChannel: MotionChannelId;
  readonly actions: readonly ChromeActionSpec[];
}

export const MOTION_CHANNEL_IDS: readonly MotionChannelId[] = Object.freeze([
  "motion",
  "spring-gesture",
  "scroll-scrub",
  "state-machine-vector",
  "off-thread-compositor",
]);

export const STUDIO_CREATIVE_INTENTS: readonly StudioCreativeIntent[] = Object.freeze([
  "sketch",
  "ink",
  "color",
  "lettering",
  "3d-stage",
  "export-qc",
]);

export const COMPOSITOR_ONLY_PROPERTIES: readonly ("transform" | "opacity")[] = Object.freeze([
  "transform",
  "opacity",
]);

export const FORBIDDEN_LAYOUT_PROPERTIES: readonly string[] = Object.freeze([
  "width",
  "height",
  "top",
  "left",
  "margin",
  "padding",
]);

export const CALM_CHROME_ACTION_BUDGET = Object.freeze({
  minVisible: 5,
  maxVisible: 9,
  minCanvasPctDefault: 82,
  minCanvasPctPrecisionZoom: 88,
  precisionZoomThreshold: 2.0,
  minHitTargetPx: 44,
});

const makeAction = (
  id: string,
  labelKo: string,
  shortHintKo: string,
  shortcut: string,
  surface: ChromeActionSpec["surface"],
  priority: number,
  motionChannel: MotionChannelId,
): ChromeActionSpec =>
  Object.freeze({
    id,
    labelKo,
    shortHintKo,
    shortcut,
    surface,
    minHitPx: CALM_CHROME_ACTION_BUDGET.minHitTargetPx,
    priority,
    motionChannel,
  });

export const CREATIVE_INTENT_CHROME_CATALOG: Readonly<
  Record<StudioCreativeIntent, CreativeIntentCatalogEntry>
> = Object.freeze({
  sketch: {
    intent: "sketch",
    labelKo: "러프 스케치",
    summaryKo: "연필 질감과 빠른 컷 분할에 집중하도록 최소 도구만 배치합니다.",
    accentHueDeg: 58,
    accentOklch: "oklch(0.62 0.13 58)",
    recommendedMotionChannel: "spring-gesture",
    actions: [
      makeAction("sk-pencil", "연필 브러시", "필압 기울기 연동", "B", "top-bar", 1, "state-machine-vector"),
      makeAction("sk-eraser", "부드러운 지우개", "종이 결 유지", "E", "top-bar", 2, "state-machine-vector"),
      makeAction("sk-lasso", "올가미 이동", "부분 구도 수정", "L", "top-bar", 3, "motion"),
      makeAction("sk-undo", "되돌리기", "즉시 이전 획 복원", "Cmd+Z", "top-bar", 4, "off-thread-compositor"),
      makeAction("sk-flip", "좌우 반전", "인체 균형 확인", "H", "top-bar", 5, "spring-gesture"),
      makeAction("sk-panel-cut", "컷 분할", "세로 스크롤 간격 맞춤", "K", "side-rail", 6, "scroll-scrub"),
      makeAction("sk-onion", "어니언 스킨", "앞뒤 러프 겹쳐보기", "O", "side-rail", 7, "off-thread-compositor"),
      makeAction("sk-ref", "참고 자료 핀", "캔버스 옆 보조창", "R", "radial-drawer", 8, "motion"),
      makeAction("sk-grid", "원근 가이드", "소실점 보조선", "G", "radial-drawer", 9, "off-thread-compositor"),
      makeAction("sk-timelapse", "작업 기록", "로컬 타임랩스 스냅샷", "T", "radial-drawer", 10, "off-thread-compositor"),
    ],
  },
  ink: {
    intent: "ink",
    labelKo: "정밀 펜선",
    summaryKo: "손떨림 보정과 벡터 선 편집 중심으로 시야 방해를 최소화합니다.",
    accentHueDeg: 156,
    accentOklch: "oklch(0.58 0.13 156)",
    recommendedMotionChannel: "state-machine-vector",
    actions: [
      makeAction("ink-gpen", "G펜 잉킹", "강약 대비 선명화", "P", "top-bar", 1, "state-machine-vector"),
      makeAction("ink-stabilize", "손떨림 보정", "매끈한 곡선 추적", "S", "top-bar", 2, "spring-gesture"),
      makeAction("ink-vec-erase", "교차선 지우개", "넘친 끝선 정리", "X", "top-bar", 3, "state-machine-vector"),
      makeAction("ink-width", "선 굵기 보정", "부분 윤곽 강조", "W", "top-bar", 4, "motion"),
      makeAction("ink-rotate", "캔버스 회전", "손목 각도 맞춤", "R", "top-bar", 5, "spring-gesture"),
      makeAction("ink-ruler", "곡선 자", "매끄러운 베지어 보조", "U", "side-rail", 6, "off-thread-compositor"),
      makeAction("ink-layer", "선화 레이어", "참조 레이어 잠금", "Y", "side-rail", 7, "motion"),
      makeAction("ink-snap", "끝점 닫기", "채색 틈새 예방", "C", "radial-drawer", 8, "off-thread-compositor"),
      makeAction("ink-pressure", "필압 곡선", "펜촉 감도 미세 조정", "F", "radial-drawer", 9, "state-machine-vector"),
      makeAction("ink-mono", "흑백 대비 점검", "인쇄·스크린 선명도", "M", "radial-drawer", 10, "off-thread-compositor"),
    ],
  },
  color: {
    intent: "color",
    labelKo: "채색·명암",
    summaryKo: "참조 선화 기반 밑색 채우기와 OKLCH 명암 조화를 한눈에 다룹니다.",
    accentHueDeg: 38,
    accentOklch: "oklch(0.64 0.15 38)",
    recommendedMotionChannel: "motion",
    actions: [
      makeAction("col-fill", "틈새 닫기 채우기", "선화 안쪽 원클릭 밑색", "G", "top-bar", 1, "state-machine-vector"),
      makeAction("col-cell", "셀 명암 브러시", "2·3단 그림자 경계", "B", "top-bar", 2, "state-machine-vector"),
      makeAction("col-eyedrop", "색상 추출", "작가 팔레트 연동", "I", "top-bar", 3, "off-thread-compositor"),
      makeAction("col-clip", "클리핑 잠금", "밑색 밖 번짐 방지", "C", "top-bar", 4, "motion"),
      makeAction("col-oklch", "OKLCH 조색", "일정한 밝기 색조 이동", "K", "top-bar", 5, "motion"),
      makeAction("col-multiply", "곱하기 그림자", "분위기 조명 얹기", "M", "side-rail", 6, "off-thread-compositor"),
      makeAction("col-gradient", "하늘·배경 그라데이션", "부드러운 공기 원근", "D", "side-rail", 7, "scroll-scrub"),
      makeAction("col-lut", "장면 색보정", "컷 간 톤 통일", "L", "radial-drawer", 8, "off-thread-compositor"),
      makeAction("col-tone", "스크린톤", "만화 질감 점묘", "T", "radial-drawer", 9, "off-thread-compositor"),
      makeAction("col-proof", "모바일 화면 미리보기", "색역·명도 확인", "V", "radial-drawer", 10, "motion"),
    ],
  },
  lettering: {
    intent: "lettering",
    labelKo: "식자·말풍선",
    summaryKo: "세로 스크롤 시선 흐름과 호흡에 맞춘 대사·효과음 배치를 돕습니다.",
    accentHueDeg: 215,
    accentOklch: "oklch(0.58 0.12 215)",
    recommendedMotionChannel: "scroll-scrub",
    actions: [
      makeAction("let-bubble", "말풍선 배치", "자동 여백 균형", "T", "top-bar", 1, "motion"),
      makeAction("let-tail", "꼬리 방향", "화자 시선 추적", "A", "top-bar", 2, "spring-gesture"),
      makeAction("let-font", "대사 글꼴", "한글 자간·행간 유지", "F", "top-bar", 3, "off-thread-compositor"),
      makeAction("let-sfx", "효과음 스타일", "외곽선·강조 변형", "S", "top-bar", 4, "state-machine-vector"),
      makeAction("let-scroll", "스크롤 호흡 미리보기", "모바일 1:1 컷 스크럽", "P", "top-bar", 5, "scroll-scrub"),
      makeAction("let-polish", "번역투 다듬기", "자연스러운 구어체 제안", "W", "side-rail", 6, "motion"),
      makeAction("let-safe", "여백 안전선", "글자 잘림 방지", "G", "side-rail", 7, "off-thread-compositor"),
      makeAction("let-locale", "다국어 식자판", "원문·번역 레이어 분리", "L", "radial-drawer", 8, "motion"),
      makeAction("let-glossary", "호칭 일관성", "캐릭터 말투 점검", "N", "radial-drawer", 9, "off-thread-compositor"),
      makeAction("let-export-script", "대사표 추출", "편집자 검수용 CSV", "E", "radial-drawer", 10, "off-thread-compositor"),
    ],
  },
  "3d-stage": {
    intent: "3d-stage",
    labelKo: "3D 배경 무대",
    summaryKo: "카메라 구도와 3D 소품·조명을 부드러운 스프링 관성으로 맞춥니다.",
    accentHueDeg: 185,
    accentOklch: "oklch(0.57 0.12 185)",
    recommendedMotionChannel: "spring-gesture",
    actions: [
      makeAction("stage-orbit", "카메라 궤도", "관성 감쇠 시점 이동", "1", "top-bar", 1, "spring-gesture"),
      makeAction("stage-lens", "초점 거리", "광각·망원 구도 전환", "2", "top-bar", 2, "motion"),
      makeAction("stage-sun", "태양각 조명", "시간대별 그림자 방향", "3", "top-bar", 3, "spring-gesture"),
      makeAction("stage-line", "2D 선화 추출", "외곽선·주름선 투영", "4", "top-bar", 4, "off-thread-compositor"),
      makeAction("stage-pose", "인물 배치", "지면 높이 자동 맞춤", "5", "top-bar", 5, "motion"),
      makeAction("stage-snap", "구도 북마크", "자주 쓰는 앵글 저장", "6", "side-rail", 6, "motion"),
      makeAction("stage-depth", "심도 안개", "원경 분리감 조절", "7", "side-rail", 7, "off-thread-compositor"),
      makeAction("stage-clip", "단면 자르기", "실내 천장·벽면 투시", "8", "radial-drawer", 8, "off-thread-compositor"),
      makeAction("stage-bake", "컷으로 굽기", "선화·음영 레이어 생성", "9", "radial-drawer", 9, "off-thread-compositor"),
      makeAction("stage-reset", "기본 시점 복원", "수평 정렬 초기화", "0", "radial-drawer", 10, "spring-gesture"),
    ],
  },
  "export-qc": {
    intent: "export-qc",
    labelKo: "검수·내보내기",
    summaryKo: "권리 BOM 확인과 연재 플랫폼 규격 슬라이스를 한 번에 검증합니다.",
    accentHueDeg: 142,
    accentOklch: "oklch(0.56 0.13 142)",
    recommendedMotionChannel: "off-thread-compositor",
    actions: [
      makeAction("qc-rights", "권리 BOM 점검", "폰트·소재 라이선스 확인", "R", "top-bar", 1, "off-thread-compositor"),
      makeAction("qc-slice", "세로 컷 분할", "연재 규격 자동 절단", "S", "top-bar", 2, "scroll-scrub"),
      makeAction("qc-mobile", "모바일 가독성", "작은 화면 대사 확인", "M", "top-bar", 3, "motion"),
      makeAction("qc-slop", "문장 자연스러움", "번역투·상투어 최종 점검", "A", "top-bar", 4, "motion"),
      makeAction("qc-export", "원고 내보내기", "검증 완료본 패키징", "Cmd+E", "top-bar", 5, "off-thread-compositor"),
      makeAction("qc-color", "색역·명도 검사", "sRGB 안전 변환", "C", "side-rail", 6, "off-thread-compositor"),
      makeAction("qc-backup", "로컬 스냅샷", "OPFS 안전 백업", "B", "side-rail", 7, "off-thread-compositor"),
      makeAction("qc-diff", "이전 화 비교", "작화·톤 일관성 대조", "D", "radial-drawer", 8, "motion"),
      makeAction("qc-c2pa", "창작 이력 서명", "작가 원본 증명 메타", "K", "radial-drawer", 9, "off-thread-compositor"),
      makeAction("qc-checklist", "마감 체크리스트", "누락 컷·오타 최종 확인", "L", "radial-drawer", 10, "off-thread-compositor"),
    ],
  },
});
