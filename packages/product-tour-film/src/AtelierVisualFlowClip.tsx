import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export const ATELIER_FLOW_FPS = 30;
export const ATELIER_FLOW_STAGE_FRAMES = 90;
export const ATELIER_FLOW_STAGE_COUNT = 3;
export const ATELIER_FLOW_TOTAL_FRAMES =
  ATELIER_FLOW_STAGE_FRAMES * ATELIER_FLOW_STAGE_COUNT;
export const ATELIER_FLOW_WIDTH = 960;
export const ATELIER_FLOW_HEIGHT = 540;

export type AtelierFlowStageId = "draw" | "stage3d" | "publish";
export type AtelierFlowLocale = "ko" | "en";

export interface AtelierFlowStageSpec {
  readonly id: AtelierFlowStageId;
  readonly indexLabel: string;
  readonly startFrame: number;
  readonly pigment: string;
  readonly pigmentSoft: string;
  readonly pigmentSecondary: string;
  readonly mainArtSrc: string;
  readonly subArtSrc: string;
  readonly emblemSrc: string;
  readonly badge: Readonly<Record<AtelierFlowLocale, string>>;
  readonly title: Readonly<Record<AtelierFlowLocale, string>>;
  readonly hudTag: Readonly<Record<AtelierFlowLocale, string>>;
  readonly chips: readonly [
    Readonly<Record<AtelierFlowLocale, string>>,
    Readonly<Record<AtelierFlowLocale, string>>,
    Readonly<Record<AtelierFlowLocale, string>>,
  ];
}

export const ATELIER_FLOW_STAGES: readonly [
  AtelierFlowStageSpec,
  AtelierFlowStageSpec,
  AtelierFlowStageSpec,
] = [
  {
    id: "draw",
    indexLabel: "01",
    startFrame: 0,
    pigment: "oklch(0.72 0.175 32)",
    pigmentSoft: "oklch(0.72 0.175 32 / 0.2)",
    pigmentSecondary: "oklch(0.8 0.155 72)",
    mainArtSrc: "/brand/luminous-atelier-20261114/scene-hero-living-atelier.webp",
    subArtSrc: "/brand/product-tour/03-draw.png",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-studio.webp",
    badge: { ko: "2D 작화 · 채색", en: "2D Ink & Color" },
    title: { ko: "필압 펜·말풍선으로 바로 첫 컷", en: "Draw & letter your first cut" },
    hudTag: { ko: "필압 1,024단 · 스마트 말풍선", en: "1,024-Level Ink · Smart Balloon" },
    chips: [
      { ko: "필압 브러시", en: "Pressure Brush" },
      { ko: "스마트 말풍선", en: "Smart Balloon" },
      { ko: "자동 로컬 저장", en: "Instant Save" },
    ],
  },
  {
    id: "stage3d",
    indexLabel: "02",
    startFrame: ATELIER_FLOW_STAGE_FRAMES,
    pigment: "oklch(0.74 0.145 238)",
    pigmentSoft: "oklch(0.74 0.145 238 / 0.2)",
    pigmentSecondary: "oklch(0.78 0.135 196)",
    mainArtSrc: "/brand/atelier-editorial/pipeline-three-stage-transform.webp",
    subArtSrc: "/brand/product-tour/05-3d.png",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-bg3d-stage.webp",
    badge: { ko: "3D 구도 · 라이브 선화", en: "3D Stage & Live Ink" },
    title: { ko: "3D 공간 돌리고 1초 선화 추출", en: "Orbit 3D sets & bake crisp lines" },
    hudTag: { ko: "FOV 38° · 실시간 선화 변환", en: "FOV 38° · Live Ink Bake" },
    chips: [
      { ko: "공간 배치", en: "Set Blocking" },
      { ko: "캐릭터 포즈", en: "Pose Rig" },
      { ko: "원클릭 선화", en: "Live Ink Bake" },
    ],
  },
  {
    id: "publish",
    indexLabel: "03",
    startFrame: ATELIER_FLOW_STAGE_FRAMES * 2,
    pigment: "oklch(0.76 0.155 158)",
    pigmentSoft: "oklch(0.76 0.155 158 / 0.2)",
    pigmentSecondary: "oklch(0.79 0.155 72)",
    mainArtSrc: "/brand/atelier-editorial/studio-live-collab-desk.webp",
    subArtSrc: "/brand/product-tour/09-publish.png",
    emblemSrc: "/assets/studio/vibrant-sprites/emblem-production.webp",
    badge: { ko: "검수 · 원클릭 출고", en: "Review & Export" },
    title: { ko: "모바일 가독성 확인 후 바로 출고", en: "Verify mobile scroll & export" },
    hudTag: { ko: "800×1280px · 출고 규격 통과", en: "800×1280px · Preflight Ready" },
    chips: [
      { ko: "핀 피드백", en: "Pinned Review" },
      { ko: "권리 자동 점검", en: "Rights Check" },
      { ko: "PSD · 세로 분할", en: "PSD & Slice" },
    ],
  },
] as const;

export function atelierFlowStageIndexAtFrame(frame: number): 0 | 1 | 2 {
  const clamped = Math.max(0, Math.min(ATELIER_FLOW_TOTAL_FRAMES - 1, frame));
  const raw = Math.floor(clamped / ATELIER_FLOW_STAGE_FRAMES);
  return (raw <= 0 ? 0 : raw === 1 ? 1 : 2);
}

export type AtelierVisualFlowClipProps = {
  readonly locale?: AtelierFlowLocale;
};

const SURFACE = {
  stageBg: "oklch(0.145 0.008 66)",
  cardBg: "oklch(0.195 0.01 66 / 0.92)",
  panelBg: "oklch(0.17 0.009 66 / 0.88)",
  hudBg: "oklch(0.155 0.01 66 / 0.88)",
  fg: "oklch(0.965 0.008 84)",
  fgMuted: "oklch(0.8 0.012 78)",
  line: "oklch(0.96 0.008 84 / 0.16)",
  lineStrong: "oklch(0.96 0.008 84 / 0.3)",
  scrim: "oklch(0.12 0.008 65 / 0.72)",
} as const;

export function AtelierVisualFlowClip({
  locale = "ko",
}: AtelierVisualFlowClipProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const stageIndex = atelierFlowStageIndexAtFrame(frame);
  const stage = ATELIER_FLOW_STAGES[stageIndex];
  const localFrame = frame - stage.startFrame;

  const enterSpring = spring({
    frame: localFrame,
    fps,
    config: { damping: 24, stiffness: 190, mass: 0.85 },
  });

  const secondarySpring = spring({
    frame: Math.max(0, localFrame - 7),
    fps,
    config: { damping: 22, stiffness: 210, mass: 0.8 },
  });

  const hudSpring = spring({
    frame: Math.max(0, localFrame - 12),
    fps,
    config: { damping: 20, stiffness: 230, mass: 0.75 },
  });

  const stageProgress = interpolate(
    localFrame,
    [0, ATELIER_FLOW_STAGE_FRAMES - 1],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const wipePct = interpolate(
    localFrame,
    [8, ATELIER_FLOW_STAGE_FRAMES - 12],
    [16, 86],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    },
  );

  const mainRotateY = interpolate(
    localFrame,
    [0, ATELIER_FLOW_STAGE_FRAMES - 1],
    [-7, 4],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const mainRotateX = interpolate(
    localFrame,
    [0, ATELIER_FLOW_STAGE_FRAMES - 1],
    [4, -2],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const orbFloatY = interpolate(
    localFrame,
    [0, ATELIER_FLOW_STAGE_FRAMES * 0.5, ATELIER_FLOW_STAGE_FRAMES - 1],
    [0, -10, 2],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  const strokeDashOffset = interpolate(
    localFrame,
    [4, 52],
    [460, 0],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    },
  );

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(92% 88% at 18% 16%, ${stage.pigmentSoft}, transparent 60%), radial-gradient(75% 75% at 86% 82%, oklch(0.75 0.14 196 / 0.14), transparent 62%), ${SURFACE.stageBg}`,
        color: SURFACE.fg,
        fontFamily: "'Pretendard Variable', 'Pretendard', -apple-system, sans-serif",
        overflow: "hidden",
        padding: "28px 32px 34px",
        display: "grid",
        gridTemplateColumns: "330px 1fr",
        gap: 24,
        alignItems: "center",
      }}
    >
      {/* 좌측: 텍스트를 최소화한 직관적 상태 HUD */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 14,
          zIndex: 2,
          opacity: interpolate(localFrame, [0, 10], [0.2, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
          transform: `translate3d(0, ${(1 - enterSpring) * 14}px, 0)`,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            alignSelf: "flex-start",
            padding: "6px 12px",
            borderRadius: 999,
            border: `1px solid ${stage.pigment}`,
            background: stage.pigmentSoft,
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: "-0.01em",
          }}
        >
          <span
            style={{
              fontFamily: "'Space Grotesk', monospace",
              fontVariantNumeric: "tabular-nums",
              color: stage.pigment,
            }}
          >
            {stage.indexLabel}
          </span>
          <span>{stage.badge[locale]}</span>
        </div>

        <div
          style={{
            fontSize: 28,
            fontWeight: 700,
            lineHeight: 1.22,
            letterSpacing: "-0.03em",
            wordBreak: "keep-all",
          }}
        >
          {stage.title[locale]}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 2 }}>
          {stage.chips.map((chip, chipIdx) => {
            const chipReveal = spring({
              frame: Math.max(0, localFrame - 4 - chipIdx * 4),
              fps,
              config: { damping: 24, stiffness: 240 },
            });
            return (
              <span
                key={chip.en}
                style={{
                  padding: "6px 11px",
                  borderRadius: 10,
                  border: `1px solid ${SURFACE.lineStrong}`,
                  background: SURFACE.panelBg,
                  color: SURFACE.fgMuted,
                  fontSize: 12.5,
                  fontWeight: 600,
                  transform: `scale(${0.92 + chipReveal * 0.08})`,
                  opacity: 0.35 + chipReveal * 0.65,
                }}
              >
                {chip[locale]}
              </span>
            );
          })}
        </div>

        {/* 3단 스테이지 진행 인디케이터 */}
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          {ATELIER_FLOW_STAGES.map((item, idx) => {
            const active = idx === stageIndex;
            const done = idx < stageIndex;
            return (
              <div
                key={item.id}
                style={{
                  flex: 1,
                  height: 5,
                  borderRadius: 999,
                  background: SURFACE.line,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: active ? `${stageProgress * 100}%` : done ? "100%" : "0%",
                    background: item.pigment,
                    borderRadius: 999,
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* 우측: 3D 원근 멀티 레이어 비주얼 무대 */}
      <div
        style={{
          position: "relative",
          height: 440,
          perspective: 1100,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {/* 후면 아틀리에 아트워크 카드 */}
        <div
          style={{
            position: "relative",
            width: 520,
            height: 360,
            borderRadius: 22,
            border: `1.5px solid ${SURFACE.lineStrong}`,
            background: SURFACE.cardBg,
            overflow: "hidden",
            transform: `rotateX(${mainRotateX.toFixed(2)}deg) rotateY(${mainRotateY.toFixed(2)}deg) scale(${(0.94 + enterSpring * 0.06).toFixed(3)})`,
            boxShadow: `0 28px 60px -20px ${SURFACE.scrim}`,
          }}
        >
          <img
            src={stage.mainArtSrc}
            alt=""
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${(1.03 + stageProgress * 0.05).toFixed(3)})`,
            }}
          />

          {/* 공정별 맞춤형 인터랙티브 벡터 연출 레이어 */}
          <svg
            viewBox="0 0 520 360"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              pointerEvents: "none",
            }}
          >
            {stage.id === "draw" ? (
              <>
                <path
                  d="M 42 292 C 128 192, 224 314, 332 162 C 392 86, 444 126, 486 72"
                  fill="none"
                  stroke={stage.pigment}
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeDasharray={460}
                  strokeDashoffset={strokeDashOffset}
                />
                <path
                  d="M 64 306 C 148 228, 240 322, 352 184"
                  fill="none"
                  stroke={stage.pigmentSecondary}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeDasharray={360}
                  strokeDashoffset={strokeDashOffset * 0.85}
                  opacity={0.82}
                />
              </>
            ) : stage.id === "stage3d" ? (
              <g opacity={0.58}>
                <line x1="0" y1="268" x2="520" y2="268" stroke={stage.pigment} strokeWidth="1.2" strokeDasharray="6 6" />
                <line x1="260" y1="128" x2="56" y2="360" stroke={stage.pigment} strokeWidth="1.2" />
                <line x1="260" y1="128" x2="260" y2="360" stroke={stage.pigment} strokeWidth="1.2" />
                <line x1="260" y1="128" x2="464" y2="360" stroke={stage.pigment} strokeWidth="1.2" />
              </g>
            ) : (
              <g opacity={0.78}>
                <rect
                  x="156"
                  y="24"
                  width="208"
                  height="312"
                  rx="18"
                  fill="none"
                  stroke={stage.pigment}
                  strokeWidth="2"
                  strokeDasharray="8 6"
                />
                <line x1="156" y1="142" x2="364" y2="142" stroke={stage.pigmentSecondary} strokeWidth="1.5" />
                <line x1="156" y1="246" x2="364" y2="246" stroke={stage.pigmentSecondary} strokeWidth="1.5" />
              </g>
            )}
          </svg>

          {/* Stage 2(3D)에서 실시간 스플릿 와이프 선화 스캔 바 연출 */}
          {stage.id === "stage3d" ? (
            <div
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `${wipePct.toFixed(1)}%`,
                width: 3,
                background: stage.pigment,
                boxShadow: `0 0 18px ${stage.pigment}`,
              }}
            />
          ) : null}

          {/* 우상단 공정 상태 텔레메트리 배지 */}
          <div
            style={{
              position: "absolute",
              top: 14,
              right: 14,
              padding: "6px 12px",
              borderRadius: 999,
              border: `1px solid ${stage.pigment}`,
              background: SURFACE.hudBg,
              color: SURFACE.fg,
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: "-0.01em",
              transform: `translate3d(0, ${((1 - hudSpring) * -10).toFixed(1)}px, 0) scale(${(0.9 + hudSpring * 0.1).toFixed(3)})`,
              opacity: hudSpring,
            }}
          >
            {stage.hudTag[locale]}
          </div>
        </div>

        {/* 전면 플로팅 실제 에디터 미니 프레임 (Z-depth 패럴랙스) */}
        <div
          style={{
            position: "absolute",
            right: 8,
            bottom: 14,
            width: 236,
            height: 156,
            borderRadius: 16,
            border: `1.5px solid ${stage.pigment}`,
            background: SURFACE.cardBg,
            overflow: "hidden",
            transform: `translate3d(0, ${((1 - secondarySpring) * 24 + orbFloatY * 0.5).toFixed(1)}px, 36px) scale(${(0.9 + secondarySpring * 0.1).toFixed(3)})`,
            boxShadow: `0 18px 40px -12px ${SURFACE.scrim}`,
          }}
        >
          <img
            src={stage.subArtSrc}
            alt=""
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </div>

        {/* 좌상단 플로팅 3D 엠블럼 메달리온 */}
        <div
          style={{
            position: "absolute",
            left: 10,
            top: 14,
            width: 76,
            height: 76,
            borderRadius: 20,
            border: `1.5px solid ${stage.pigment}`,
            background: `radial-gradient(circle at 30% 25%, ${stage.pigmentSoft}, ${SURFACE.cardBg})`,
            display: "grid",
            placeItems: "center",
            transform: `translate3d(0, ${orbFloatY.toFixed(1)}px, 42px) scale(${(0.88 + enterSpring * 0.12).toFixed(3)})`,
            boxShadow: `0 14px 30px -10px ${SURFACE.scrim}`,
          }}
        >
          <img
            src={stage.emblemSrc}
            alt=""
            style={{ width: 58, height: 58, objectFit: "contain" }}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
}
