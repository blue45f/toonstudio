/**
 * 벤치마크 발표 덱 슬라이드 데이터 (Remotion 1920×1080 · 30fps · 슬라이드당 6초).
 *
 * 수치는 아래 근거 모듈에서만 가져오고, 측정 조건·게이트 기준·함수 계산값을 구분해 표기한다.
 * - AI 품질 게이트: apps/web/src/domains/creator/ai/studio-ai-quality-benchmark.ts
 * - 업계 패리티: apps/web/src/domains/creator/ai/studio-webtoon-industry-benchmarks.ts
 * - 드로잉 스코어카드: apps/web/src/domains/creator/drawing/studio-illustration-benchmark-scorecard.ts
 * - bg3d 도입 게이트: apps/web/src/domains/creator/bg3d/studio-bg3d-engine-benchmark-analysis.ts
 * - 브러시 런타임: apps/web/src/domains/creator/brush/stroke-sandbox/brush-studio-runtime-benchmark.ts
 */

export type BenchmarkDeckVisualKind =
  | "overview-map"
  | "weight-bars"
  | "score-bars"
  | "metric-table"
  | "ratio-bars"
  | "competitor-table"
  | "gate-table"
  | "method-stack";

export interface BenchmarkDeckMetric {
  readonly value: string;
  readonly label: string;
  readonly status: "current" | "target" | "gate";
}

export interface BenchmarkDeckBar {
  readonly label: string;
  readonly valueLabel: string;
  /** 막대 길이 비율 (0..1, 축별 최대값 기준). */
  readonly fraction: number;
}

export interface BenchmarkDeckTableRow {
  readonly label: string;
  readonly base: string;
  readonly value: string;
  readonly badge: string;
}

export interface BenchmarkDeckSlide {
  readonly id: string;
  readonly slideNumber: number;
  readonly kicker: string;
  readonly title: string;
  readonly subtitle: string;
  readonly visualKind: BenchmarkDeckVisualKind;
  readonly tableHead: readonly [string, string, string];
  readonly bars: readonly BenchmarkDeckBar[];
  readonly tableRows: readonly BenchmarkDeckTableRow[];
  readonly nodes: readonly [string, string, string, string];
  readonly metrics: readonly [BenchmarkDeckMetric, BenchmarkDeckMetric, BenchmarkDeckMetric];
  readonly takeaway: string;
  readonly source: string;
  readonly route: string;
}

export const BENCHMARK_DECK_CLIP_WIDTH = 1920;
export const BENCHMARK_DECK_CLIP_HEIGHT = 1080;
export const BENCHMARK_DECK_CLIP_FPS = 30;
export const BENCHMARK_DECK_SLIDE_DURATION_FRAMES = 180;

/**
 * 고정 캔버스 표 레이아웃 계약. 렌더러와 데이터 테스트가 같은 값을 공유해
 * 셀 텍스트가 열 폭·카드 높이를 넘으면 테스트에서 먼저 걸린다.
 * 표 폭 815px는 좌측 카드(그리드 1.08fr, 좌우 패딩 72, 카드 패딩 36) 기준 보수값이다.
 */
export const BENCHMARK_DECK_TABLE_LAYOUT = {
  tableWidthPx: 815,
  /** 카드 620px에서 패딩·머리말·테이크어웨이를 뺀 표 가용 높이 보수값. */
  tableAvailableHeightPx: 440,
  headerHeightPx: 26,
  /** 행이 이 수 이상이면 촘촘한 행 높이(패딩 6px·글자 16px)를 쓴다. */
  denseRowThreshold: 8,
  denseRowPaddingYPx: 6,
  rowPaddingYPx: 9,
  lineHeightPx: 22,
  maxTableRows: 10,
  /** 종류별 열 비율 [라벨, 기준, 값, 배지]. 합은 1이다. */
  columnRatios: {
    "gate-table": [0.24, 0.44, 0.2, 0.12],
    "metric-table": [0.38, 0.22, 0.26, 0.14],
    "competitor-table": [0.42, 0.16, 0.28, 0.14],
  },
} as const;

export type BenchmarkDeckTableKind = keyof typeof BENCHMARK_DECK_TABLE_LAYOUT.columnRatios;

const BENCHMARK_HUB_ROUTE = "/about/technology/benchmarks";

export const BENCHMARK_DECK_CLIP_SLIDES: readonly BenchmarkDeckSlide[] = [
  {
    id: "benchmark-overview-map",
    slideNumber: 1,
    kicker: "01 · BENCHMARK MAP",
    title: "숫자로 읽는 ToonStudio 벤치마크",
    subtitle: "AI 품질·업계 패리티·드로잉·3D 엔진·런타임, 다섯 갈래 근거를 한 장에 모았다",
    visualKind: "overview-map",
    tableHead: ["항목", "기준", "값"],
    bars: [],
    tableRows: [],
    nodes: [
      "AI 품질 게이트 · 10축",
      "업계 패리티 · 20개 서비스",
      "드로잉 스코어카드 · 종합 2.70×",
      "bg3d 도입 게이트 · 런타임 실측",
    ],
    metrics: [
      { value: "2.70×", label: "드로잉 종합 우위 (기본 설정)", status: "current" },
      { value: "90점", label: "업계 패리티 종합 (기본 조건)", status: "current" },
      { value: "9장", label: "벤치마크 발표 슬라이드 · 54초", status: "current" },
    ],
    takeaway: "게이트 기준·함수 계산값·실측을 구분해 표기한다. 측정하지 않은 수치는 목표라고 밝힌다.",
    source: "studio-illustration-benchmark-scorecard.ts · studio-webtoon-industry-benchmarks.ts 외 각 슬라이드 하단 표기",
    route: BENCHMARK_HUB_ROUTE,
  },
  {
    id: "ai-quality-gate",
    slideNumber: 2,
    kicker: "02 · AI QUALITY GATE",
    title: "AI 품질 게이트: 10개 축 가중 평가",
    subtitle: "공급자·모델 라벨이 아니라 제작 결과물을 재는, 모델 독립 품질 게이트",
    visualKind: "weight-bars",
    tableHead: ["항목", "기준", "값"],
    bars: [
      { label: "캐릭터 동일성", valueLabel: "20%", fraction: 1 },
      { label: "스타일 일관성", valueLabel: "12%", fraction: 0.6 },
      { label: "해부·얼굴", valueLabel: "10%", fraction: 0.5 },
      { label: "구도 가독성", valueLabel: "10%", fraction: 0.5 },
      { label: "편집 가능성", valueLabel: "10%", fraction: 0.5 },
      { label: "레터링 정확도", valueLabel: "8%", fraction: 0.4 },
      { label: "배경 연속성", valueLabel: "8%", fraction: 0.4 },
      { label: "워크플로 효율", valueLabel: "8%", fraction: 0.4 },
      { label: "권리·출처", valueLabel: "8%", fraction: 0.4 },
      { label: "신뢰성", valueLabel: "6%", fraction: 0.3 },
    ],
    tableRows: [],
    nodes: ["", "", "", ""],
    metrics: [
      { value: "≥ 82점", label: "종합 합격 기준", status: "gate" },
      { value: "≥ 68점", label: "최악 케이스 하한", status: "gate" },
      { value: "≥ 95%", label: "완료율 · p95 ≤ 45초 · 중대 실패 0건", status: "gate" },
    ],
    takeaway: "축별 최소 기준(캐릭터 ≥ 85·편집 ≥ 80·권리 ≥ 90·신뢰성 ≥ 80)도 함께 통과해야 한다.",
    source: "studio-ai-quality-benchmark.ts · DEFAULT_STUDIO_AI_QUALITY_THRESHOLDS (합격 기준, 실측 결과 아님)",
    route: BENCHMARK_HUB_ROUTE,
  },
  {
    id: "industry-parity",
    slideNumber: 3,
    kicker: "03 · INDUSTRY PARITY",
    title: "업계 패리티: 20개 서비스 기준 종합 90점",
    subtitle: "국내외 웹툰 AI 제작 서비스 20종을 벤치마크한 6개 축 동등성 평가",
    visualKind: "score-bars",
    tableHead: ["항목", "기준", "값"],
    bars: [
      { label: "5단계 서사 · 복선 회수", valueLabel: "92점", fraction: 0.92 },
      { label: "캐릭터 시드 · 다각도 연기", valueLabel: "90점", fraction: 0.9 },
      { label: "3D 렌즈 · 4레이어 분해", valueLabel: "90점", fraction: 0.9 },
      { label: "모바일 스크롤 S-Curve", valueLabel: "89점", fraction: 0.89 },
      { label: "컬러 스크립트 · 조명 리그", valueLabel: "89점", fraction: 0.89 },
      { label: "연속성 감수 · SFX 연출", valueLabel: "88점", fraction: 0.88 },
    ],
    tableRows: [],
    nodes: ["", "", "", ""],
    metrics: [
      { value: "90점", label: "종합 패리티 (기본 조건)", status: "current" },
      { value: "20개", label: "벤치마크 비교 서비스", status: "current" },
      { value: "96점", label: "Claude 연동 시 종합 (조건부)", status: "target" },
    ],
    takeaway: "기본 조건(컷 4·샘플 10장·한국어·Claude 미연동) 종합 90점. 소량 10장 캐릭터 고정 효율 95점.",
    source: "studio-webtoon-industry-benchmarks.ts · evaluateWebtoonAiCompetitorParity 기본 조건 산출값",
    route: BENCHMARK_HUB_ROUTE,
  },
  {
    id: "drawing-performance",
    slideNumber: 4,
    kicker: "04 · DRAWING PERFORMANCE",
    title: "드로잉 성능: 지연 5.84ms · 처리량 24만 dabs/s",
    subtitle: "Clip Studio Paint 기준점 대비, 기본 설정(데스크톱·보정 3·습식 혼합) 함수 계산값",
    visualKind: "metric-table",
    tableHead: ["지표", "비교 기준", "ToonStudio 실측"],
    bars: [],
    tableRows: [
      { label: "입력→픽셀 스트로크 지연시간(p95)", base: "14.8ms", value: "5.84ms", badge: "2.53×" },
      { label: "실시간 브러시 댑 처리량", base: "100,000 dabs/s", value: "240,000 dabs/s", badge: "2.40×" },
      { label: "브러시 크기·투명도·보정 조작 이동거리", base: "388px", value: "82px", badge: "4.73×" },
      { label: "실시간 서버 동기화·타임랩스 양자화 차분 압축률", base: "1.00×", value: "2.65×", badge: "2.65×" },
    ],
    nodes: ["", "", "", ""],
    metrics: [
      { value: "3.08×", label: "성능 평균 우위", status: "current" },
      { value: "2.0× 달성", label: "전 지표 목표 통과", status: "current" },
      { value: "기본 설정", label: "데스크톱 · 보정 3 · 습식 혼합", status: "gate" },
    ],
    takeaway: "지연·처리량·조작 이동·압축 4개 지표 모두 2.0× 목표를 넘는다.",
    source: "studio-illustration-benchmark-scorecard.ts · evaluateStudioCspBenchmarkScorecard 기본 설정 계산값",
    route: BENCHMARK_HUB_ROUTE,
  },
  {
    id: "drawing-quality",
    slideNumber: 5,
    kicker: "05 · DRAWING QUALITY",
    title: "드로잉 품질: 8개 지표 모두 2.15× 이상",
    subtitle: "잠재 안료·종이 물리·습식·선·톤, 품질 8개 축의 우위 배율",
    visualKind: "ratio-bars",
    tableHead: ["항목", "기준", "값"],
    bars: [
      { label: "잠재 안료 색채 충실도", valueLabel: "2.33×", fraction: 2.33 / 3 },
      { label: "종이 요철·강모 물리", valueLabel: "2.45×", fraction: 2.45 / 3 },
      { label: "습식 모세관·침전", valueLabel: "2.42×", fraction: 2.42 / 3 },
      { label: "필압 테이퍼·서브픽셀 AA", valueLabel: "2.26×", fraction: 2.26 / 3 },
      { label: "임파스토 광택·글레이징", valueLabel: "2.15×", fraction: 2.15 / 3 },
      { label: "딥펜·크로마토그래피", valueLabel: "2.58×", fraction: 2.58 / 3 },
      { label: "망점 SDF·OKLab 그라데이션", valueLabel: "2.48×", fraction: 2.48 / 3 },
      { label: "스마트 채우기·리터칭", valueLabel: "2.54×", fraction: 2.54 / 3 },
    ],
    tableRows: [],
    nodes: ["", "", "", ""],
    metrics: [
      { value: "2.40×", label: "품질 평균 우위", status: "current" },
      { value: "8 / 8", label: "2.15× 이상 달성 지표", status: "current" },
      { value: "2.15×", label: "임파스토 실측값 (라이브 측정)", status: "gate" },
    ],
    takeaway: "안료·종이·습식·선·톤 전 영역에서 2.15× 이상. 녹색 채도 실측 2.05×·캐시 적중 85.7%.",
    source: "studio-illustration-benchmark-scorecard.ts · measureLivePigmentEngineBenchmark 실측 포함",
    route: BENCHMARK_HUB_ROUTE,
  },
  {
    id: "drawing-features",
    slideNumber: 6,
    kicker: "06 · DRAWING FEATURES",
    title: "드로잉 기능: 10개 지표 평균 2.63×",
    subtitle: "브러시 엔진·다기종 UX·벡터·컬러·오픈소스 내재화, 기능 10개 축의 우위 배율",
    visualKind: "ratio-bars",
    tableHead: ["항목", "기준", "값"],
    bars: [
      { label: "V6 머티리얼 그래프 11슬롯", valueLabel: "2.20×", fraction: 2.2 / 3 },
      { label: "멀티 엔진 레인 6개", valueLabel: "2.40×", fraction: 2.4 / 3 },
      { label: "다기종 반응형 UX", valueLabel: "2.50×", fraction: 2.5 / 3 },
      { label: "6-DoF 스타일러스·듀얼 브러시", valueLabel: "2.65×", fraction: 2.65 / 3 },
      { label: "표현형 브러시 개성", valueLabel: "2.75×", fraction: 2.75 / 3 },
      { label: "벡터·룰러·타임랩스", valueLabel: "2.68×", fraction: 2.68 / 3 },
      { label: "OKLab 중간색·근사색", valueLabel: "2.62×", fraction: 2.62 / 3 },
      { label: "Magma·Kleki·CSL", valueLabel: "2.72×", fraction: 2.72 / 3 },
      { label: "Procreate Silica·Pencil Filters", valueLabel: "2.84×", fraction: 2.84 / 3 },
      { label: "오픈·상용 브러시 분류 통합", valueLabel: "2.92×", fraction: 2.92 / 3 },
    ],
    tableRows: [],
    nodes: ["", "", "", ""],
    metrics: [
      { value: "2.63×", label: "기능 평균 우위", status: "current" },
      { value: "10 / 10", label: "2.20× 이상 달성 지표", status: "current" },
      { value: "2.92×", label: "최고: 브러시 분류 통합", status: "current" },
    ],
    takeaway: "Magma·Kleki 실측: 프리셋 19종·틸트 확장 2.4×·와이어 압축 25.7×·스케치 연결 2.35.",
    source: "studio-illustration-benchmark-scorecard.ts · measureMagmaAndKlekiEngineBenchmark 실측 포함",
    route: BENCHMARK_HUB_ROUTE,
  },
  {
    id: "competitor-table",
    slideNumber: 7,
    kicker: "07 · COMPETITOR TABLE",
    title: "경쟁사 9종 대비 종합 우위 2.0× 이상",
    subtitle: "데스크톱 5종·웹 4종, 지연·처리량 기준점과 종합 우위 배율 대조",
    visualKind: "competitor-table",
    tableHead: ["도구", "지연 (p95)", "처리량"],
    bars: [],
    tableRows: [
      { label: "ToonStudio (기준)", base: "5.84ms", value: "240,000 dabs/s", badge: "기준" },
      { label: "Clip Studio Paint EX 3.x", base: "14.8ms", value: "100,000 dabs/s", badge: "2.70×" },
      { label: "Procreate 5.3 (Valkyrie)", base: "9.8ms", value: "135,000 dabs/s", badge: "2.50×" },
      { label: "Escape Motions Rebelle 7 Pro", base: "18.5ms", value: "68,000 dabs/s", badge: "2.81×" },
      { label: "PaintStorm Studio 2.5", base: "15.2ms", value: "88,000 dabs/s", badge: "2.76×" },
      { label: "Krita 5.2", base: "17.4ms", value: "82,000 dabs/s", badge: "2.84×" },
      { label: "Magma Studio 2.2 (WebGL Collaborative)", base: "11.4ms", value: "118,000 dabs/s", badge: "2.65×" },
      { label: "Kleki Web Paint (Brush & Filter Suite)", base: "13.8ms", value: "85,000 dabs/s", badge: "3.00×" },
      { label: "Excalidraw (Collaborative Whiteboard)", base: "12.2ms", value: "78,000 dabs/s", badge: "3.18×" },
      { label: "tldraw SDK (Infinite Canvas)", base: "11.8ms", value: "82,000 dabs/s", badge: "3.07×" },
    ],
    nodes: ["", "", "", ""],
    metrics: [
      { value: "9종", label: "비교 경쟁사 (데스크톱 5·웹 4)", status: "current" },
      { value: "9 / 9", label: "종합 우위 2.0× 이상", status: "current" },
      { value: "1.68×", label: "가장 낮은 지연 우위 (Procreate 대비)", status: "gate" },
    ],
    takeaway: "종합 우위는 전 항목 2.0× 이상. 지연 우위만 보면 Procreate 대비 1.68×로 가장 낮다.",
    source: "studio-illustration-benchmark-scorecard.ts · competitorComparisons / webCompetitorComparisons",
    route: BENCHMARK_HUB_ROUTE,
  },
  {
    id: "bg3d-adoption-gates",
    slideNumber: 8,
    kicker: "08 · BG3D ADOPTION GATES",
    title: "bg3d 엔진 도입 게이트: 승인 맥락 한정 판정",
    subtitle: "프레임·편집 용량·입력 지연·화질 패리티·복구, 9개 도입 게이트 기준",
    visualKind: "gate-table",
    tableHead: ["도입 게이트", "기준", "비고"],
    bars: [],
    tableRows: [
      { label: "프레임 시간 개선", base: "≥ 25%", value: "대형 장면 기준", badge: "필수" },
      { label: "편집 가능 객체 규모", base: "≥ 2×", value: "대형 장면 기준", badge: "필수" },
      { label: "장면별 프레임 회귀", base: "≤ 5%", value: "장면별 상한", badge: "필수" },
      { label: "장면별 편집 유지율", base: "≥ 90%", value: "장면별 하한", badge: "필수" },
      { label: "입력 지연 p95", base: "≤ 100ms", value: "후보 엔진", badge: "필수" },
      { label: "도구 오픈 gzip 회귀", base: "≤ 15%", value: "후보 엔진", badge: "필수" },
      { label: "소크 지속 시간", base: "≥ 30분", value: "복구·메모리 검증", badge: "필수" },
      { label: "픽셀 오차", base: "불일치 ≤ 0.5% · 채널 ≤ 16 · 평균 ≤ 1", value: "RGBA 골든 패리티", badge: "필수" },
      { label: "깊이 오차", base: "불일치 ≤ 0.5% · 차이 ≤ 0.005 · 평균 ≤ 0.0005", value: "깊이 골든 패리티", badge: "필수" },
    ],
    nodes: ["", "", "", ""],
    metrics: [
      { value: "9종", label: "도입 게이트", status: "gate" },
      { value: "승인 맥락", label: "기기·코퍼스·빌드 한정 판정", status: "gate" },
      { value: "전역 아님", label: "엔진 교체 결정이 아님", status: "target" },
    ],
    takeaway: "합격은 승인된 맥락 한정 자격이다. 전역 엔진 교체 결정으로 읽으면 안 된다.",
    source: "studio-bg3d-engine-benchmark-analysis.ts · STUDIO_BG3D_ENGINE_ADOPTION_POLICY",
    route: BENCHMARK_HUB_ROUTE,
  },
  {
    id: "runtime-measurement",
    slideNumber: 9,
    kicker: "09 · RUNTIME MEASUREMENT",
    title: "브러시 런타임 실측과 WASM 4계층",
    subtitle: "CPU·WebGPU 커널로 직접 재는 런타임 벤치마크와 4계층 엔진 스택",
    visualKind: "method-stack",
    tableHead: ["항목", "기준", "값"],
    bars: [],
    tableRows: [],
    nodes: [
      "L1 · React Thin UI",
      "L2 · Shared Memory64 Arena",
      "L3 · Rust SIMD128 커널",
      "L4 · WebGPU · OPFS",
    ],
    metrics: [
      { value: "2.05×", label: "녹색 채도 (선형 대비 실측)", status: "current" },
      { value: "85.7%", label: "안료 캐시 적중률 (웜업 후)", status: "current" },
      { value: "4.0", label: "배럴 롤 캘리그라피 대비", status: "current" },
    ],
    takeaway: "CPU 댑 커널 180,000작업·WebGPU 262,144작업으로 실측한다. 안정성 기준: p95/p50 ≤ 2.8·이벤트 루프 p95 < 50ms.",
    source: "brush-studio-v5-runtime-benchmark.ts · MotionAndBenchmarkVisuals.tsx (WASM 4계층)",
    route: BENCHMARK_HUB_ROUTE,
  },
];

export const BENCHMARK_DECK_TOTAL_FRAMES =
  BENCHMARK_DECK_CLIP_SLIDES.length * BENCHMARK_DECK_SLIDE_DURATION_FRAMES;

export function slideIndexForBenchmarkDeckFrame(frame: number): number {
  const clamped = Math.max(0, Math.min(BENCHMARK_DECK_TOTAL_FRAMES - 1, Math.floor(frame)));
  return Math.min(
    BENCHMARK_DECK_CLIP_SLIDES.length - 1,
    Math.floor(clamped / BENCHMARK_DECK_SLIDE_DURATION_FRAMES),
  );
}

export function frameForBenchmarkDeckSlideIndex(slideIndex: number): number {
  const clamped = Math.max(0, Math.min(BENCHMARK_DECK_CLIP_SLIDES.length - 1, Math.floor(slideIndex)));
  return clamped * BENCHMARK_DECK_SLIDE_DURATION_FRAMES;
}
