/**
 * [자료 안내] 부록 클립(미연결)이다. 기술 발표 대표본은 엔지니어링 세미나 덱 28장(/about/technology/deck)이며, 이 클립은 그 부록 챕터 후보로 유지한다. 웹 앱 사용처가 생기기 전까지 발표 순서에 넣지 않는다.
 */

import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

/**
 * 코드·기술 설명 심화 덱 (TechDeck 10슬라이드의 후속).
 * 발표자가 "무엇인지–어떻게 동작하는지–왜 중요한지"를 설명할 수 있게
 * 슬라이드마다 근거 파일·문서(source)를 함께 싣는다.
 * 수치는 스냅샷 날짜와 함께 적고, 현재 HEAD 실측과 다르면 둘 다 적는다.
 */

export type TechDeepDiveVisualKind =
  | "pipeline-flow"
  | "layer-stack"
  | "compare-table"
  | "node-grid";

export interface TechDeepDiveMetric {
  readonly value: string;
  readonly label: string;
  readonly status: "current" | "target";
}

export interface TechDeepDiveTableRow {
  readonly label: string;
  readonly snapshot: string;
  readonly current: string;
  readonly note: "changed" | "note";
}

export type TechDeepDiveVisual =
  | { readonly kind: "pipeline-flow"; readonly steps: readonly string[] }
  | { readonly kind: "layer-stack"; readonly layers: readonly string[] }
  | { readonly kind: "compare-table"; readonly rows: readonly TechDeepDiveTableRow[] }
  | { readonly kind: "node-grid"; readonly nodes: readonly [string, string, string, string] };

export interface TechDeepDiveSlide {
  readonly id: string;
  readonly slideNumber: number;
  readonly kicker: string;
  readonly title: string;
  readonly subtitle: string;
  readonly visual: TechDeepDiveVisual;
  readonly metrics: readonly [TechDeepDiveMetric, TechDeepDiveMetric, TechDeepDiveMetric];
  readonly takeaway: string;
  readonly route: string;
  /** 근거 파일·문서. 발표자 노트와 사실 확인용이다. */
  readonly source: string;
}

export type TechCodeDeepDiveClipProps = {
  readonly reducedMotion?: boolean;
  readonly showPresenterFooter?: boolean;
};

export const TECH_DEEP_DIVE_CLIP_WIDTH = 1920;
export const TECH_DEEP_DIVE_CLIP_HEIGHT = 1080;
export const TECH_DEEP_DIVE_CLIP_FPS = 30;
export const TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES = 180;

/** Calm Atelier 1920×1080 프레젠테이션 팔레트 (TechDeck과 동일). */
const ATELIER = {
  paper: "#FAF8F3",
  linen: "#F3F0E8",
  card: "#FFFFFF",
  forest: "#1F4435",
  forestSoft: "rgba(31, 68, 53, 0.10)",
  forestMid: "rgba(31, 68, 53, 0.24)",
  sage: "#2E6F52",
  ochre: "#9A6700",
  ochreSoft: "rgba(154, 103, 0, 0.12)",
  slate: "#2D5A7B",
  ink: "#1B2621",
  ink2: "#43524A",
  ink3: "#5D6D65",
  border: "rgba(34, 62, 48, 0.14)",
  grid: "rgba(34, 62, 48, 0.05)",
} as const;

export const TECH_DEEP_DIVE_SLIDES: readonly TechDeepDiveSlide[] = [
  {
    id: "monorepo-map",
    slideNumber: 1,
    kicker: "01 · MONOREPO MAP",
    title: "모노레포 지도 — 앱 6개·서비스 1개·패키지 14개",
    subtitle: "무엇이 어디에 있는지: 앱은 표면, 패키지는 공용 경계, 추론은 별도 서비스",
    visual: {
      kind: "layer-stack",
      layers: [
        "apps/web · Vite/React — 사용자·창작자 웹",
        "apps/api · NestJS — HTTP·WebSocket·DB",
        "apps/admin-web · mobile · desktop-sync · brush-lab",
        "services/creator-inference — 선택형 GPU 추론",
        "packages/* — contracts·core·studio-* 14개",
      ],
    },
    metrics: [
      { value: "6개 앱", label: "웹·관리·API·모바일·동기화·브러시 랩", status: "current" },
      { value: "14개 패키지", label: "공용 경계만 패키지로 승격", status: "current" },
      { value: "0건", label: "앱 간 소스 직접 참조", status: "current" },
    ],
    takeaway: "앱은 서로의 소스를 직접 import하지 않고, 공용 코드는 packages의 공개 진입점만 씁니다.",
    route: "/about/technology/architecture",
    source: "ARCHITECTURE.md §2·§4",
  },
  {
    id: "studio-authority",
    slideNumber: 2,
    kicker: "02 · STUDIO AUTHORITY",
    title: "스튜디오 권위 분리 — 문서·명령·렌더링을 나눈다",
    subtitle: "한 파일이 모든 것을 알지 않게: 문서 권위와 렌더러 역할 원장을 분리",
    visual: {
      kind: "node-grid",
      nodes: ["문서 · 명령 · history", "저장 · 내구성 · 복구", "렌더링 · 엔진 역할 원장", "협업 · CRDT · 에셋"],
    },
    metrics: [
      { value: "9개 권위", label: "문서·명령·history·저장·렌더링·협업·내구성·에셋·도구", status: "current" },
      { value: "1개 원장", label: "renderer-roles.ts가 렌더러 역할의 단일 권위", status: "current" },
      { value: "0건", label: "packages → apps 역참조", status: "current" },
    ],
    takeaway: "렌더러를 바꿀 때 문서·저장 코드를 건드리지 않는 것이 목표입니다.",
    route: "/studio/manual",
    source: "ARCHITECTURE.md §7 · packages/studio-engine-registry/src/renderer-roles.ts",
  },
  {
    id: "webgpu-render-pipeline",
    slideNumber: 3,
    kicker: "03 · WEBGPU RENDER",
    title: "WebGPU 렌더 파이프라인 — 입력부터 화면까지",
    subtitle: "gpu-next: 스타일러스 예측·WGSL·버퍼 풀·타일 캐시·HDR 디더",
    visual: {
      kind: "pipeline-flow",
      steps: [
        "스타일러스 예측",
        "WGSL 셰이더",
        "버퍼 풀 · 워밍업",
        "파이프라인 워밍업 큐",
        "프레임 예산 · LRU 타일",
        "HDR 디더",
      ],
    },
    metrics: [
      { value: "WebGPU 우선", label: "미지원 기기는 WebGL2 폴백", status: "current" },
      { value: "5개 워커", label: "UI·렌더·기하·시뮬레이션·코덱 분리", status: "current" },
      { value: "60/30fps", label: "인터랙티브 품질 단계 예산", status: "current" },
    ],
    takeaway: "무거운 연산은 워커·WASM으로 빼고, 메인 스레드는 입력과 화면에만 씁니다.",
    route: "/studio",
    source: "apps/web/src/domains/creator/render/gpu-acceleration/ · STUDIO_3D_DCC_MANUAL.md §14",
  },
  {
    id: "bg3d-pipeline",
    slideNumber: 4,
    kicker: "04 · 3D STAGE PIPELINE",
    title: "3D 무대 — Build·Pose·Shot·Live Ink",
    subtitle: "한 장면 위에서 공간 조립부터 선화 추출까지, 8패스 렌더로 PSD까지",
    visual: {
      kind: "pipeline-flow",
      steps: ["Build 공간 조립", "Pose 캐릭터 포즈", "Shot 카메라 컷", "Live Ink 선화 추출"],
    },
    metrics: [
      { value: "8패스 렌더", label: "Beauty·선화·그림자·깊이·ID·법선·재질·모션", status: "current" },
      { value: "PSD 내보내기", label: "패스별 레이어 분리", status: "current" },
      { value: "24종 소품", label: "Meshy 검증 소품 즉시 배치", status: "current" },
    ],
    takeaway: "3D를 고쳐도 2D 보정선은 Live Ink Bridge가 따라가며 지킵니다.",
    route: "/studio/bg3d",
    source: "STUDIO_3D_DCC_MANUAL.md §8·§11 · PRODUCT.md",
  },
  {
    id: "writer-room-7-stages",
    slideNumber: 5,
    kicker: "05 · WRITER ROOM AI",
    title: "작가실 AI 7단계 — 전제부터 대사까지",
    subtitle: "각 단계는 이전 단계만 참조하고, 초안은 검토 뒤 수락해야 본문에 들어간다",
    visual: {
      kind: "pipeline-flow",
      steps: ["전제", "시놉시스", "회차 개요", "비트", "장면", "컷 계획", "대사 · SFX"],
    },
    metrics: [
      { value: "7단계", label: "이전 단계 맥락만 참조", status: "current" },
      { value: "수락제", label: "검토 후보 → 수락 시 본문 교체", status: "current" },
      { value: "비파괴", label: "원고 자동 덮어쓰기 없음", status: "current" },
    ],
    takeaway: "AI는 초안을 제안하고, 사람이 고른 것만 원고가 됩니다.",
    route: "/studio",
    source: "apps/web/src/domains/creator/workspace/writer-room-ai.ts · docs/qa/ai-feature-e2e-inventory-2026-11-23.md",
  },
  {
    id: "ai-tools-map",
    slideNumber: 6,
    kicker: "06 · AI TOOLS MAP",
    title: "AI 기능 지도 — 패널이 곧 기능 목록",
    subtitle: "배경·채색·일관성·연출·3D 생성·디렉터, 한 곳이 아니라 각 공정 옆에",
    visual: {
      kind: "node-grid",
      nodes: ["배경 생성 · 채색", "캐릭터 일관성", "코믹 디렉터 · 구성", "3D 생성 · Luna 디렉터"],
    },
    metrics: [
      { value: "Luna", label: "AI 크리에이티브 디렉터", status: "current" },
      { value: "비파괴 초안", label: "동의 없이 원고 덮어쓰기 없음", status: "current" },
      { value: "BYOK", label: "유료 키는 사용자 직접 연결", status: "current" },
    ],
    takeaway: "AI 도구는 공정 옆에 붙어 있고, 원고의 최종 결정권은 작가에게 있습니다.",
    route: "/studio",
    source: "apps/web/src/domains/creator/ai/StudioAi*.tsx · PRODUCT.md",
  },
  {
    id: "asset-scale-sources",
    slideNumber: 7,
    kicker: "07 · ASSET SCALE",
    title: "에셋 규모 — 숫자의 출처를 함께 읽는다",
    subtitle: "테마 팩·배치 가능 에셋·프리셋: 커밋 스냅샷과 현재 HEAD 실측은 다릅니다",
    visual: {
      kind: "compare-table",
      rows: [
        { label: "테마 팩", snapshot: "42개 (2026-10-22)", current: "49개 (현재 HEAD)", note: "changed" },
        { label: "배치 가능 에셋", snapshot: "13,597개 (2026-10-22)", current: "1,929개 (현재 HEAD)", note: "changed" },
        { label: "프리셋", snapshot: "9개 (2026-10-22)", current: "0개 (현재 HEAD)", note: "changed" },
        { label: "과거 나열 수치", snapshot: "실제 제공 수 아님 (원장 2026-10-28)", current: "1,929개 (현재 HEAD)", note: "note" },
      ],
    },
    metrics: [
      { value: "9종 테마", label: "도시·중세·자연·실내·SF·공포·사막·늪·기타", status: "current" },
      { value: "CC0 14 + 구매 35", label: "권리 원장 allow 팩 구성", status: "current" },
      { value: "61팩 원장", label: "증빙 없는 팩은 hold가 기본", status: "current" },
    ],
    takeaway: "발표할 때는 스냅샷 날짜를 함께 말합니다. 숫자는 권리 원장을 통과한 뒤에야 서빙됩니다.",
    route: "/studio/bg3d",
    source: "theme-packs.json (HEAD 실측) · docs/studio/creator-bundle-theme-packs-20261021.md",
  },
  {
    id: "local-first-save",
    slideNumber: 8,
    kicker: "08 · LOCAL-FIRST SAVE",
    title: "로컬 우선 저장 — 기기에 먼저, 클라우드는 나중에",
    subtitle: "SQLite WASM + OPFS가 원본, 6패스 CRDT 번들이 동기화 단위",
    visual: {
      kind: "pipeline-flow",
      steps: ["SQLite WASM + OPFS", "스냅샷 · 휴지통", "6패스 CRDT 번들", "R2 증분 동기화", "desktop-sync 양방향"],
    },
    metrics: [
      { value: "로컬 원본", label: "서비스 워커는 권위 저장소 아님", status: "current" },
      { value: "6패스", label: "CRDT·에셋 저장 계약 (migration 0121)", status: "current" },
      { value: "오프라인 편집", label: "API 점검 중에도 원고 편집", status: "current" },
    ],
    takeaway: "네트워크가 끊겨도 원고는 기기에 있고, 돌아오면 바뀐 부분만 올립니다.",
    route: "/about/technology/infrastructure",
    source: "ARCHITECTURE.md (migration 0121) · PRODUCT.md · apps/desktop-sync",
  },
];

export const TECH_DEEP_DIVE_TOTAL_FRAMES =
  TECH_DEEP_DIVE_SLIDES.length * TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES;

export function slideIndexForDeepDiveFrame(frame: number): number {
  const clamped = Math.max(0, Math.min(TECH_DEEP_DIVE_TOTAL_FRAMES - 1, Math.floor(frame)));
  return Math.min(
    TECH_DEEP_DIVE_SLIDES.length - 1,
    Math.floor(clamped / TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES),
  );
}

export function frameForDeepDiveSlideIndex(slideIndex: number): number {
  const clamped = Math.max(0, Math.min(TECH_DEEP_DIVE_SLIDES.length - 1, Math.floor(slideIndex)));
  return clamped * TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES;
}

export type TechCodeDeepDiveFrameViewProps = TechCodeDeepDiveClipProps & {
  readonly frame: number;
  readonly fps: number;
};

function visualItemCount(visual: TechDeepDiveVisual): number {
  if (visual.kind === "pipeline-flow") return visual.steps.length;
  if (visual.kind === "layer-stack") return visual.layers.length;
  if (visual.kind === "compare-table") return visual.rows.length;
  return visual.nodes.length;
}

function DeepDiveVisual({
  visual,
  activeIndex,
}: {
  readonly visual: TechDeepDiveVisual;
  readonly activeIndex: number;
}) {
  if (visual.kind === "pipeline-flow") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, justifyContent: "center" }}>
        {visual.steps.map((step, idx) => {
          const isActive = idx === activeIndex;
          const isPast = idx < activeIndex;
          return (
            <div key={step} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
              <div
                style={{
                  width: "100%",
                  borderRadius: 16,
                  padding: "13px 20px",
                  backgroundColor: isActive ? ATELIER.forest : isPast ? ATELIER.forestSoft : ATELIER.linen,
                  color: isActive ? ATELIER.paper : ATELIER.ink,
                  border: `2px solid ${isActive ? ATELIER.forest : ATELIER.border}`,
                  display: "flex",
                  alignItems: "center",
                  gap: 16,
                  boxSizing: "border-box",
                }}
              >
                <span
                  style={{
                    fontSize: 17,
                    fontWeight: 900,
                    fontVariantNumeric: "tabular-nums",
                    color: isActive ? "rgba(250, 248, 243, 0.76)" : ATELIER.forest,
                  }}
                >
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <span style={{ fontSize: 23, fontWeight: 800, lineHeight: 1.3, wordBreak: "keep-all" }}>
                  {step}
                </span>
              </div>
              {idx < visual.steps.length - 1 ? (
                <span style={{ fontSize: 18, fontWeight: 900, color: ATELIER.forest, lineHeight: 1.1 }}>↓</span>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }
  if (visual.kind === "layer-stack") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14, flex: 1, justifyContent: "center" }}>
        {visual.layers.map((layer, idx) => {
          const isActive = idx === activeIndex;
          return (
            <div
              key={layer}
              style={{
                borderRadius: 18,
                padding: "24px 26px",
                backgroundColor: isActive ? ATELIER.forest : ATELIER.linen,
                color: isActive ? ATELIER.paper : ATELIER.ink,
                border: `2px solid ${isActive ? ATELIER.forest : ATELIER.border}`,
                display: "flex",
                alignItems: "center",
                gap: 16,
                boxSizing: "border-box",
              }}
            >
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  letterSpacing: "0.08em",
                  color: isActive ? "rgba(250, 248, 243, 0.76)" : ATELIER.forest,
                }}
              >
                L{idx + 1}
              </span>
              <span style={{ fontSize: 23, fontWeight: 800, lineHeight: 1.35, wordBreak: "keep-all" }}>
                {layer}
              </span>
            </div>
          );
        })}
      </div>
    );
  }
  if (visual.kind === "compare-table") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1, justifyContent: "center" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.05fr 1fr 1fr",
            gap: 12,
            padding: "0 18px",
            fontSize: 16,
            fontWeight: 800,
            color: ATELIER.ink3,
            letterSpacing: "0.04em",
          }}
        >
          <span>항목</span>
          <span>과거 스냅샷</span>
          <span>현재 HEAD</span>
        </div>
        {visual.rows.map((row, idx) => {
          const isActive = idx === activeIndex;
          return (
            <div
              key={row.label}
              style={{
                display: "grid",
                gridTemplateColumns: "1.05fr 1fr 1fr",
                gap: 12,
                borderRadius: 16,
                padding: "18px",
                backgroundColor: isActive ? ATELIER.forest : ATELIER.linen,
                color: isActive ? ATELIER.paper : ATELIER.ink,
                border: `2px solid ${isActive ? ATELIER.forest : ATELIER.border}`,
                alignItems: "center",
                boxSizing: "border-box",
              }}
            >
              <span style={{ fontSize: 21, fontWeight: 800, wordBreak: "keep-all" }}>{row.label}</span>
              <span
                style={{
                  fontSize: 19,
                  fontWeight: 700,
                  color: isActive ? "rgba(250, 248, 243, 0.82)" : ATELIER.ink2,
                  wordBreak: "keep-all",
                }}
              >
                {row.snapshot}
              </span>
              <span style={{ fontSize: 19, fontWeight: 800, wordBreak: "keep-all" }}>
                {row.current}
                {row.note === "note" ? " ⚠" : ""}
              </span>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22, flex: 1, alignContent: "center" }}>
      {visual.nodes.map((node, idx) => {
        const isActive = idx === activeIndex;
        return (
          <div
            key={node}
            style={{
              borderRadius: 20,
              padding: "28px 24px",
              backgroundColor: isActive ? ATELIER.forest : ATELIER.linen,
              color: isActive ? ATELIER.paper : ATELIER.ink,
              border: `2px solid ${isActive ? ATELIER.forest : ATELIER.border}`,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <span
              style={{
                fontSize: 15,
                fontWeight: 800,
                letterSpacing: "0.08em",
                color: isActive ? "rgba(250, 248, 243, 0.76)" : ATELIER.forest,
              }}
            >
              NODE 0{idx + 1}
            </span>
            <span style={{ fontSize: 25, fontWeight: 800, lineHeight: 1.3, wordBreak: "keep-all" }}>
              {node}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 프레임 번호만으로 1920×1080 Calm Atelier PPT 슬라이드를 결정론적으로 렌더한다. */
export function TechCodeDeepDiveFrameView({
  frame,
  fps,
  reducedMotion = false,
  showPresenterFooter = true,
}: TechCodeDeepDiveFrameViewProps) {
  const safeFps = fps > 0 ? fps : TECH_DEEP_DIVE_CLIP_FPS;
  const slideIndex = slideIndexForDeepDiveFrame(frame);
  const slide = TECH_DEEP_DIVE_SLIDES[slideIndex] ?? TECH_DEEP_DIVE_SLIDES[0];
  const localFrame = Math.max(0, frame - slideIndex * TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES);
  const slideProgress = Math.min(1, localFrame / TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES);

  const entranceOpacity = reducedMotion
    ? 1
    : interpolate(localFrame, [0, 14], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const entranceY = reducedMotion
    ? 0
    : interpolate(localFrame, [0, 16], [18, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cardSpring = reducedMotion
    ? 1
    : spring({
        frame: Math.max(0, localFrame - 6),
        fps: safeFps,
        config: { damping: 20, stiffness: 150, mass: 0.8 },
      });

  const itemCount = visualItemCount(slide.visual);
  const activeItemIdx = Math.min(
    itemCount - 1,
    Math.floor((localFrame / TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES) * itemCount),
  );

  return (
    <div
      data-tech-deep-dive-frame={frame}
      data-tech-deep-dive-slide-id={slide.id}
      data-tech-deep-dive-slide-number={slide.slideNumber}
      style={{
        position: "relative",
        width: TECH_DEEP_DIVE_CLIP_WIDTH,
        height: TECH_DEEP_DIVE_CLIP_HEIGHT,
        backgroundColor: ATELIER.paper,
        backgroundImage: `linear-gradient(to right, ${ATELIER.grid} 1px, transparent 1px), linear-gradient(to bottom, ${ATELIER.grid} 1px, transparent 1px)`,
        backgroundSize: "48px 48px",
        color: ATELIER.ink,
        fontFamily:
          '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
        boxSizing: "border-box",
        padding: "56px 72px 48px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        overflow: "hidden",
      }}
    >
      {/* 상단 슬라이드 헤더 */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: `1.5px solid ${ATELIER.border}`,
          paddingBottom: 22,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <span
            style={{
              padding: "8px 18px",
              borderRadius: 999,
              backgroundColor: ATELIER.forestSoft,
              border: `1.5px solid ${ATELIER.forestMid}`,
              color: ATELIER.forest,
              fontSize: 19,
              fontWeight: 800,
              letterSpacing: "0.08em",
            }}
          >
            {slide.kicker}
          </span>
          <span style={{ fontSize: 18, fontWeight: 700, color: ATELIER.ink3 }}>
            TOONSTUDIO TECH DEEP DIVE · CALM ATELIER
          </span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 18,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <span
            style={{
              padding: "8px 16px",
              borderRadius: 12,
              backgroundColor: ATELIER.linen,
              border: `1px solid ${ATELIER.border}`,
              fontSize: 18,
              fontWeight: 700,
              color: ATELIER.ink2,
            }}
          >
            {slide.route}
          </span>
          <span style={{ fontSize: 28, fontWeight: 900, color: ATELIER.forest }}>
            {String(slide.slideNumber).padStart(2, "0")} / {String(TECH_DEEP_DIVE_SLIDES.length).padStart(2, "0")}
          </span>
        </div>
      </div>

      {/* 본문 2단 레이아웃 */}
      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: "1.08fr 0.92fr",
          gap: 44,
          alignItems: "center",
          padding: "32px 0",
          opacity: entranceOpacity,
          transform: `translateY(${entranceY}px)`,
        }}
      >
        {/* 좌측: 구조 시각 패널 */}
        <div
          style={{
            height: 620,
            borderRadius: 28,
            backgroundColor: ATELIER.card,
            border: `2px solid ${ATELIER.border}`,
            boxShadow: "0 20px 52px rgba(27, 38, 33, 0.08)",
            padding: 36,
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            transform: `scale(${(0.96 + 0.04 * cardSpring).toFixed(4)})`,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 18, fontWeight: 800, color: ATELIER.forest, letterSpacing: "0.06em" }}>
              TECH DIAGRAM · {slide.visual.kind.toUpperCase().replace("-", " ")}
            </span>
            <span
              style={{
                padding: "5px 14px",
                borderRadius: 999,
                backgroundColor: ATELIER.linen,
                fontSize: 15,
                fontWeight: 700,
                color: ATELIER.ink2,
              }}
            >
              SLIDE {slide.slideNumber}
            </span>
          </div>

          <DeepDiveVisual visual={slide.visual} activeIndex={activeItemIdx} />

          <div
            style={{
              borderRadius: 18,
              backgroundColor: ATELIER.linen,
              border: `1px solid ${ATELIER.border}`,
              padding: "18px 24px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
            }}
          >
            <span style={{ fontSize: 18, fontWeight: 700, color: ATELIER.ink2, wordBreak: "keep-all" }}>
              {slide.takeaway}
            </span>
          </div>
        </div>

        {/* 우측: 제목 · 핵심 지표 3종 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: 52,
                fontWeight: 900,
                lineHeight: 1.2,
                letterSpacing: "-0.025em",
                wordBreak: "keep-all",
                color: ATELIER.ink,
              }}
            >
              {slide.title}
            </h1>
            <p
              style={{
                margin: "20px 0 0",
                fontSize: 24,
                fontWeight: 500,
                lineHeight: 1.55,
                wordBreak: "keep-all",
                color: ATELIER.ink2,
              }}
            >
              {slide.subtitle}
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {slide.metrics.map((metric) => {
              const isTarget = metric.status === "target";
              return (
                <div
                  key={metric.label}
                  style={{
                    borderRadius: 20,
                    backgroundColor: ATELIER.card,
                    border: `1.5px solid ${ATELIER.border}`,
                    padding: "20px 24px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 18,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 30, fontWeight: 900, color: ATELIER.forest, fontVariantNumeric: "tabular-nums" }}>
                      {metric.value}
                    </div>
                    <div style={{ marginTop: 4, fontSize: 19, fontWeight: 700, color: ATELIER.ink2 }}>
                      {metric.label}
                    </div>
                  </div>
                  <span
                    style={{
                      padding: "7px 14px",
                      borderRadius: 999,
                      fontSize: 15,
                      fontWeight: 800,
                      backgroundColor: isTarget ? ATELIER.ochreSoft : ATELIER.forestSoft,
                      color: isTarget ? ATELIER.ochre : ATELIER.forest,
                    }}
                  >
                    {isTarget ? "향후 목표" : "현재 구현"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 하단 발표자 진행 바 + 근거 */}
      {showPresenterFooter ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8 }}>
            {TECH_DEEP_DIVE_SLIDES.map((item, idx) => {
              const isPast = idx < slideIndex;
              const isCurrent = idx === slideIndex;
              return (
                <div
                  key={item.id}
                  style={{
                    flex: 1,
                    height: 8,
                    borderRadius: 999,
                    backgroundColor: "rgba(34, 62, 48, 0.14)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: isPast ? "100%" : isCurrent ? `${Math.round(slideProgress * 100)}%` : "0%",
                      height: "100%",
                      backgroundColor: ATELIER.forest,
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 16,
              fontWeight: 700,
              color: ATELIER.ink3,
              fontVariantNumeric: "tabular-nums",
              gap: 24,
            }}
          >
            <span style={{ wordBreak: "keep-all" }}>근거: {slide.source}</span>
            <span style={{ whiteSpace: "nowrap" }}>ToonStudio · Remotion 1920×1080 · {safeFps}fps</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** 1920×1080 30fps 8슬라이드 코드·기술 심화 Remotion 컴포지션. */
export function TechCodeDeepDiveClip({
  reducedMotion = false,
  showPresenterFooter = true,
}: TechCodeDeepDiveClipProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill>
      <TechCodeDeepDiveFrameView
        frame={frame}
        fps={fps}
        reducedMotion={reducedMotion}
        showPresenterFooter={showPresenterFooter}
      />
    </AbsoluteFill>
  );
}
