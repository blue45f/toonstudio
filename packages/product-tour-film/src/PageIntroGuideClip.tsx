import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export const PAGE_INTRO_GUIDE_FPS = 30;
export const PAGE_INTRO_GUIDE_DURATION_SECONDS = 4;
export const PAGE_INTRO_GUIDE_DURATION_FRAMES =
  PAGE_INTRO_GUIDE_FPS * PAGE_INTRO_GUIDE_DURATION_SECONDS;
export const PAGE_INTRO_GUIDE_WIDTH = 960;
export const PAGE_INTRO_GUIDE_HEIGHT = 540;

export type PageIntroGuidePresetId =
  | "studio-drawing"
  | "bg3d-staging"
  | "integrations-mcp"
  | "benchmarks-verify"
  | "multi-device-watch"
  | "story-discover"
  | "market-browse"
  | "ranking-charts";

export interface PageIntroGuideStep {
  readonly label: string;
  readonly detail: string;
}

export interface PageIntroGuidePreset {
  readonly id: PageIntroGuidePresetId;
  readonly outputFileName: string;
  readonly route: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly summary: string;
  readonly imageSrc: string;
  readonly accentColor: string;
  readonly accentSoft: string;
  readonly steps: readonly [PageIntroGuideStep, PageIntroGuideStep, PageIntroGuideStep];
}

/**
 * Calm Atelier 종이 표면과 저채도 원고 색조를 렌더러 환경에 맞게 고정한다.
 * 헤드리스 Remotion 렌더러는 사이트 CSS 변수를 읽지 않으므로 명시 값으로 유지한다.
 */
const ATELIER_PALETTE = {
  paper: "#FAF8F3",
  linen: "#F3F0E8",
  card: "#FFFFFF",
  ink: "#1B2A23",
  inkMuted: "#475950",
  inkSubtle: "#6E7F76",
  border: "rgba(27, 42, 35, 0.12)",
  borderStrong: "rgba(27, 42, 35, 0.22)",
  forest: "#1F4435",
} as const;

export const PAGE_INTRO_GUIDE_PRESETS: Readonly<Record<PageIntroGuidePresetId, PageIntroGuidePreset>> = {
  "studio-drawing": {
    id: "studio-drawing",
    outputFileName: "studio-manual.mp4",
    route: "/studio/manual",
    eyebrow: "STUDIO DRAWING GUIDE",
    title: "처음 한 컷부터\n브러시·레이어·출고까지",
    summary: "검색과 직군별 가이드, 4겹 컷 분해로 필요한 조작법만 바로 찾습니다.",
    imageSrc: "brand/atelier-editorial/hero-sunlit-atelier.webp",
    accentColor: "#1F4435",
    accentSoft: "#E6EFEA",
    steps: [
      { label: "01 · 검색·목차", detail: "단축키 / 로 기능 즉시 찾기" },
      { label: "02 · 4겹 분해", detail: "3D → 선화 → 채색 → 말풍선" },
      { label: "03 · 바로 실행", detail: "예제 원고에서 한 번에 열기" },
    ],
  },
  "bg3d-staging": {
    id: "bg3d-staging",
    outputFileName: "bg3d-staging.mp4",
    route: "/studio/bg3d",
    eyebrow: "3D BACKGROUND & POSE",
    title: "3D 공간을 돌려\n컷 구도와 투시를 먼저 고정",
    summary: "교실·골목·실내 소품을 불러와 카메라 높이만 맞추고 선화로 바로 넘깁니다.",
    imageSrc: "brand/atelier-editorial/pipeline-three-stage-transform.webp",
    accentColor: "#1E5B70",
    accentSoft: "#E6F1F5",
    steps: [
      { label: "01 · 공간 배치", detail: "테마 배경과 캐릭터 포즈 선택" },
      { label: "02 · 구도 잠금", detail: "눈높이·소실점·시간대 조명 조정" },
      { label: "03 · 선화 추출", detail: "2D 캔버스 레이어로 바로 투영" },
    ],
  },
  "integrations-mcp": {
    id: "integrations-mcp",
    outputFileName: "integrations-mcp.mp4",
    route: "/integrations",
    eyebrow: "MCP · CLI · LOCAL GPU",
    title: "내 AI 도구와 로컬 GPU를\n원고 작업실에 안전하게 연결",
    summary: "MCP 설정 복사부터 공식 스킬, ₩0 Ollama 로컬 추론, 파일 왕복까지 한곳에 모았습니다.",
    imageSrc: "brand/atelier-editorial/pipeline-three-stage-transform.webp",
    accentColor: "#255748",
    accentSoft: "#E5F0EC",
    steps: [
      { label: "01 · MCP 복사", detail: "클라이언트별 설정 1클릭 복사" },
      { label: "02 · 로컬 GPU", detail: "내 PC 유휴 GPU · Ollama 연동" },
      { label: "03 · 파일 왕복", detail: "PSD · CLIP · GLB · VRM 호환" },
    ],
  },
  "benchmarks-verify": {
    id: "benchmarks-verify",
    outputFileName: "benchmarks-verify.mp4",
    route: "/about/technology/benchmarks",
    eyebrow: "CODE-GROUNDED BENCHMARKS",
    title: "5대 영역 1:1 기술 비교를\n실제 저장소 근거로 확인",
    summary: "브러시·필터·협업·3D·AI 보조의 현재 구현과 정직한 한계를 투명하게 대조합니다.",
    imageSrc: "brand/atelier-editorial/pose-studio-character-card.webp",
    accentColor: "#2F5142",
    accentSoft: "#E8F0EC",
    steps: [
      { label: "01 · 영역 선택", detail: "브러시·필터·협업·3D·AI 5종" },
      { label: "02 · 툴 열 비교", detail: "경쟁 도구 강점까지 함께 표시" },
      { label: "03 · 코드 근거", detail: "행마다 저장소 파일 경로 검증" },
    ],
  },
  "multi-device-watch": {
    id: "multi-device-watch",
    outputFileName: "multi-device-watch.mp4",
    route: "/devices",
    eyebrow: "MULTI-DEVICE & WATCH HUB",
    title: "폰 팔레트·풋 페달·워치까지\n브라우저에서 권한 팝업 없이 점검",
    summary: "가진 장비가 없어도 가상 페달과 MIDI 다이얼로 단축키 감각을 바로 시험합니다.",
    imageSrc: "brand/atelier-editorial/studio-live-collab-desk.webp",
    accentColor: "#7A4A2E",
    accentSoft: "#F5ECE6",
    steps: [
      { label: "01 · 자동 진단", detail: "권한 팝업 없이 브라우저 지원 확인" },
      { label: "02 · 가상 시험", detail: "QR 팔레트·풋 페달·MIDI 즉시 테스트" },
      { label: "03 · 워치 연동", detail: "크라운 굵기 조절 · 마감 타이머" },
    ],
  },
  "story-discover": {
    id: "story-discover",
    outputFileName: "story-discover.mp4",
    route: "/create",
    eyebrow: "STORY & WORLD BUILDING",
    title: "인물과 세계관 메모를\n바로 첫 화 콘티와 대사로",
    summary: "아이디어 한 줄에서 장면 목적과 대사를 정리해 빈 캔버스 부담을 줄입니다.",
    imageSrc: "brand/atelier-editorial/story-world-gallery.webp",
    accentColor: "#6B4554",
    accentSoft: "#F3EAEE",
    steps: [
      { label: "01 · 인물·세계", detail: "주인공 목표와 갈등 구조 정리" },
      { label: "02 · 장면 분배", detail: "회차 흐름과 컷 리듬 배치" },
      { label: "03 · 캔버스 이동", detail: "정리한 대사를 말풍선으로 연결" },
    ],
  },
  "market-browse": {
    id: "market-browse",
    outputFileName: "market-browse.mp4",
    route: "/market/browse",
    eyebrow: "RIGHTS-CHECKED ASSET MARKET",
    title: "상업용 브러시·3D 소재를\n권리 확인 뒤 원고에 바로 장착",
    summary: "문장형 검색과 라이선스 필터, 내 원고 톤 호환성까지 한 흐름으로 점검합니다.",
    imageSrc: "brand/luminous-atelier-20261114/scene-market-discover-aurora.webp",
    accentColor: "#1F5A45",
    accentSoft: "#E6F2EC",
    steps: [
      { label: "01 · 권리 필터", detail: "상업용·CC0·No-AI 여부 우선 확인" },
      { label: "02 · 원고 맞춤", detail: "Fit Lab으로 화풍·선 굵기 비교" },
      { label: "03 · 스튜디오 장착", detail: "브러시·소재 보관함에 즉시 연결" },
    ],
  },
  "ranking-charts": {
    id: "ranking-charts",
    outputFileName: "ranking-charts.mp4",
    route: "/ranking",
    eyebrow: "8-AXIS DISCOVERY RANKING",
    title: "실시간 인기부터 완결·신작까지\n여덟 관점으로 작품을 비교",
    summary: "조회·완독·별점 분포를 투명하게 확인하고 바로 다음 연재 후보를 찾습니다.",
    imageSrc: "brand/atelier-editorial/city-of-gray-alley-panel.webp",
    accentColor: "#1E4B68",
    accentSoft: "#E6EFF5",
    steps: [
      { label: "01 · 여덟 관점", detail: "인기·급상승·완결·자유연재 전환" },
      { label: "02 · 산식 공개", detail: "왜 이 순위인지 근거 지표 바로 보기" },
      { label: "03 · 탐색 연결", detail: "두 작품 비교·내 서재로 바로 이동" },
    ],
  },
};

export const PAGE_INTRO_GUIDE_PRESET_LIST: readonly PageIntroGuidePreset[] = [
  PAGE_INTRO_GUIDE_PRESETS["studio-drawing"],
  PAGE_INTRO_GUIDE_PRESETS["bg3d-staging"],
  PAGE_INTRO_GUIDE_PRESETS["integrations-mcp"],
  PAGE_INTRO_GUIDE_PRESETS["benchmarks-verify"],
  PAGE_INTRO_GUIDE_PRESETS["multi-device-watch"],
  PAGE_INTRO_GUIDE_PRESETS["story-discover"],
  PAGE_INTRO_GUIDE_PRESETS["market-browse"],
  PAGE_INTRO_GUIDE_PRESETS["ranking-charts"],
];

export interface PageIntroGuideClipProps {
  readonly presetId?: PageIntroGuidePresetId;
  readonly eyebrow?: string;
  readonly title?: string;
  readonly summary?: string;
  readonly route?: string;
  readonly imageSrc?: string;
  readonly accentColor?: string;
  readonly steps?: readonly [PageIntroGuideStep, PageIntroGuideStep, PageIntroGuideStep];
}

function StepRibbon({
  steps,
  accentColor,
  accentSoft,
}: {
  readonly steps: readonly [PageIntroGuideStep, PageIntroGuideStep, PageIntroGuideStep];
  readonly accentColor: string;
  readonly accentSoft: string;
}) {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const stepSpan = Math.max(1, durationInFrames / steps.length);
  const activeIndex = Math.min(steps.length - 1, Math.floor(frame / stepSpan));

  return (
    <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
      {steps.map((step, index) => {
        const active = index === activeIndex;
        const localStart = index * stepSpan;
        const progress = interpolate(frame, [localStart, localStart + stepSpan], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });

        return (
          <div
            key={step.label}
            style={{
              position: "relative",
              overflow: "hidden",
              borderRadius: 12,
              border: `1px solid ${active ? accentColor : ATELIER_PALETTE.border}`,
              background: active ? accentSoft : ATELIER_PALETTE.card,
              padding: "10px 14px",
              display: "flex",
              flexDirection: "column",
              gap: 3,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 800,
                  color: active ? accentColor : ATELIER_PALETTE.ink,
                  letterSpacing: "-0.01em",
                }}
              >
                {step.label}
              </span>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  background: active ? accentColor : "rgba(27, 42, 35, 0.16)",
                }}
              />
            </div>
            <span style={{ fontSize: 12, color: ATELIER_PALETTE.inkMuted }}>{step.detail}</span>
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                height: 3,
                background: "rgba(27, 42, 35, 0.06)",
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${active ? progress * 100 : index < activeIndex ? 100 : 0}%`,
                  background: accentColor,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function StageVisualFrame({
  imageSrc,
  route,
  accentColor,
}: {
  readonly imageSrc: string;
  readonly route: string;
  readonly accentColor: string;
}) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const entry = spring({
    frame,
    fps,
    config: { damping: 24, stiffness: 120, mass: 0.9 },
  });

  return (
    <div
      style={{
        position: "relative",
        height: "100%",
        borderRadius: 18,
        border: `1px solid ${ATELIER_PALETTE.borderStrong}`,
        background: ATELIER_PALETTE.card,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        boxShadow: "0 18px 40px rgba(27, 42, 35, 0.10)",
        opacity: interpolate(frame, [0, 0.35 * fps], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        }),
        translate: `${(1 - entry) * 18}px 0px`,
      }}
    >
      <div
        style={{
          height: 34,
          padding: "0 14px",
          background: ATELIER_PALETTE.linen,
          borderBottom: `1px solid ${ATELIER_PALETTE.border}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 11,
          fontWeight: 700,
          color: ATELIER_PALETTE.inkSubtle,
        }}
      >
        <span style={{ letterSpacing: 3 }}>● ● ●</span>
        <span>toonstudio.cloud{route}</span>
        <span style={{ color: accentColor }}>4s GUIDE</span>
      </div>

      <div style={{ position: "relative", flex: 1, overflow: "hidden" }}>
        <Img
          src={staticFile(imageSrc)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            scale: String(
              interpolate(frame, [0, durationInFrames], [1.02, 1.09], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.bezier(0.22, 1, 0.36, 1),
              }),
            ),
            translate: `${interpolate(frame, [0, durationInFrames], [0, -14], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            })}px 0px`,
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "linear-gradient(180deg, rgba(250, 248, 243, 0.02) 55%, rgba(27, 42, 35, 0.36) 100%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: `${interpolate(frame, [0, durationInFrames], [26, 72], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.35, 0, 0.25, 1),
            })}%`,
            top: `${interpolate(frame, [0, durationInFrames * 0.5, durationInFrames], [64, 38, 56], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            })}%`,
            width: 20,
            height: 20,
            borderRadius: 999,
            border: `2px solid ${ATELIER_PALETTE.card}`,
            background: accentColor,
            boxShadow: "0 4px 12px rgba(27, 42, 35, 0.28)",
          }}
        />
      </div>
    </div>
  );
}

function TimelineFooterBar({ accentColor }: { readonly accentColor: string }) {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const widthPct = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        position: "absolute",
        left: 36,
        right: 36,
        bottom: 18,
        height: 4,
        borderRadius: 999,
        background: "rgba(27, 42, 35, 0.10)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          height: "100%",
          width: `${widthPct}%`,
          borderRadius: 999,
          background: accentColor,
        }}
      />
    </div>
  );
}

/**
 * 960×540 · 4초 무음 에디토리얼 페이지 인트로 가이드 컴포지션.
 * 8개 허브 프리셋(`PAGE_INTRO_GUIDE_PRESETS`)을 파라미터로 주입해 결정론적으로 렌더링한다.
 */
export function PageIntroGuideClip({
  presetId = "studio-drawing",
  eyebrow,
  title,
  summary,
  route,
  imageSrc,
  accentColor,
  steps,
}: PageIntroGuideClipProps) {
  const preset = PAGE_INTRO_GUIDE_PRESETS[presetId] ?? PAGE_INTRO_GUIDE_PRESETS["studio-drawing"];
  const resolvedEyebrow = eyebrow ?? preset.eyebrow;
  const resolvedTitle = title ?? preset.title;
  const resolvedSummary = summary ?? preset.summary;
  const resolvedRoute = route ?? preset.route;
  const resolvedImageSrc = imageSrc ?? preset.imageSrc;
  const resolvedAccent = accentColor ?? preset.accentColor;
  const resolvedSteps = steps ?? preset.steps;

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(155deg, ${ATELIER_PALETTE.paper} 0%, ${ATELIER_PALETTE.linen} 100%)`,
        color: ATELIER_PALETTE.ink,
        fontFamily: "'Pretendard', 'Noto Sans KR', -apple-system, sans-serif",
        padding: "32px 36px 38px",
        display: "grid",
        gridTemplateColumns: "390px 1fr",
        gap: 28,
        alignItems: "stretch",
      }}
    >
      <section style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            width: "fit-content",
            padding: "5px 11px",
            borderRadius: 999,
            background: preset.accentSoft,
            border: `1px solid ${ATELIER_PALETTE.border}`,
            color: resolvedAccent,
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: "0.08em",
          }}
        >
          <span>●</span>
          <span>{resolvedEyebrow}</span>
        </div>

        <h1
          style={{
            margin: "14px 0 0",
            fontSize: 28,
            fontWeight: 800,
            lineHeight: 1.24,
            letterSpacing: "-0.03em",
            whiteSpace: "pre-line",
            wordBreak: "keep-all",
            color: ATELIER_PALETTE.ink,
          }}
        >
          {resolvedTitle}
        </h1>

        <p
          style={{
            margin: "10px 0 0",
            fontSize: 13.5,
            lineHeight: 1.56,
            wordBreak: "keep-all",
            color: ATELIER_PALETTE.inkMuted,
          }}
        >
          {resolvedSummary}
        </p>

        <StepRibbon
          steps={resolvedSteps}
          accentColor={resolvedAccent}
          accentSoft={preset.accentSoft}
        />
      </section>

      <StageVisualFrame
        imageSrc={resolvedImageSrc}
        route={resolvedRoute}
        accentColor={resolvedAccent}
      />

      <TimelineFooterBar accentColor={resolvedAccent} />
    </AbsoluteFill>
  );
}
