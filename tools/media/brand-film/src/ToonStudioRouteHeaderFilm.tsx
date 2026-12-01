import {
  AbsoluteFill,
  Img,
  staticFile,
  useCurrentFrame,
} from "remotion";

/*
 * Remotion은 렌더링 시점에 CSS 변수를 읽지 않으므로 DESIGN.md의 의미 토큰
 * 값을 그대로 쓴다(apps/web/src/app/styles/design-themes.css). 네 장면은
 * 라우트별 무드만 다르고 토큰 출처는 같다: 1·2장면은 Paper(light), 3장면은
 * --color-cool이 이끄는 light, 4장면은 Ink(dark) 바탕에 밝은 종이 카드다.
 * 알파 변형은 토큰 값에 /투명도를 붙인 것으로, 새 색을 만든 것이 아니다.
 */
const SCENES = [
  {
    background: "oklch(0.972 0.008 85)", // --color-canvas (light)
    surface: "oklch(0.998 0.004 85)", // --color-card (light)
    ink: "oklch(0.26 0.02 60)", // --color-fg (light)
    inkHairline: "oklch(0.26 0.02 60 / 0.1)", // --color-fg (light) 10% — 1px 헤어라인
    inkSoft: "oklch(0.26 0.02 60 / 0.18)", // --color-fg (light) 18% — 그림자·비활성 점
    inkFaint: "oklch(0.26 0.02 60 / 0.07)", // --color-fg (light) 7% — 진행 트랙
    accent: "oklch(0.5 0.2 41)", // --color-accent (light)
    accentGlow: "oklch(0.5 0.2 41 / 0.14)", // --color-accent (light) 14% — 글로우
    glow: "oklch(0.445 0.15 150 / 0.67)", // --color-good (light) 67% — 글로우
    surfaceGlass: "oklch(0.998 0.004 85 / 0.91)", // --color-card (light) 91% — 유리 표면
  },
  {
    background: "oklch(0.992 0.006 85)", // --color-panel (light)
    surface: "oklch(0.998 0.004 85)", // --color-card (light)
    ink: "oklch(0.26 0.02 60)", // --color-fg (light)
    inkHairline: "oklch(0.26 0.02 60 / 0.1)", // --color-fg (light) 10% — 1px 헤어라인
    inkSoft: "oklch(0.26 0.02 60 / 0.18)", // --color-fg (light) 18% — 그림자·비활성 점
    inkFaint: "oklch(0.26 0.02 60 / 0.07)", // --color-fg (light) 7% — 진행 트랙
    accent: "oklch(0.47 0.2 36)", // --color-accent-2 (light)
    accentGlow: "oklch(0.47 0.2 36 / 0.14)", // --color-accent-2 (light) 14% — 글로우
    glow: "oklch(0.445 0.15 150 / 0.67)", // --color-good (light) 67% — 글로우
    surfaceGlass: "oklch(0.998 0.004 85 / 0.91)", // --color-card (light) 91% — 유리 표면
  },
  {
    background: "oklch(0.972 0.008 85)", // --color-canvas (light)
    surface: "oklch(0.998 0.004 85)", // --color-card (light)
    ink: "oklch(0.26 0.02 60)", // --color-fg (light)
    inkHairline: "oklch(0.26 0.02 60 / 0.1)", // --color-fg (light) 10% — 1px 헤어라인
    inkSoft: "oklch(0.26 0.02 60 / 0.18)", // --color-fg (light) 18% — 그림자·비활성 점
    inkFaint: "oklch(0.26 0.02 60 / 0.07)", // --color-fg (light) 7% — 진행 트랙
    accent: "oklch(0.45 0.13 232)", // --color-cool (light)
    accentGlow: "oklch(0.45 0.13 232 / 0.14)", // --color-cool (light) 14% — 글로우
    glow: "oklch(0.45 0.13 232 / 0.67)", // --color-cool (light) 67% — 글로우
    surfaceGlass: "oklch(0.998 0.004 85 / 0.91)", // --color-card (light) 91% — 유리 표면
  },
  {
    background: "oklch(0.155 0.008 70)", // --color-canvas (dark)
    surface: "oklch(0.998 0.004 85)", // --color-card (light) — 어두운 바탕 위 밝은 종이 카드
    ink: "oklch(0.26 0.02 60)", // --color-fg (light) — 밝은 카드 위 먹색 글자
    inkHairline: "oklch(0.26 0.02 60 / 0.1)", // --color-fg (light) 10% — 1px 헤어라인
    inkSoft: "oklch(0.26 0.02 60 / 0.18)", // --color-fg (light) 18% — 그림자·비활성 점
    inkFaint: "oklch(0.26 0.02 60 / 0.07)", // --color-fg (light) 7% — 진행 트랙
    accent: "oklch(0.8 0.15 150)", // --color-good (dark)
    accentGlow: "oklch(0.8 0.15 150 / 0.14)", // --color-good (dark) 14% — 글로우
    glow: "oklch(0.247 0.011 64 / 0.67)", // --color-raised (dark) 67% — 글로우
    surfaceGlass: "oklch(0.998 0.004 85 / 0.91)", // --color-card (light) 91% — 유리 표면
  },
] as const;

const image = staticFile("brand/studio-scene.svg");
export function ToonStudioRouteHeaderFilm() {
  const frame = useCurrentFrame();
  const chapter = Math.min(3, Math.floor(frame / 180));
  const local = frame % 180;
  const scene = SCENES[chapter];
  const phase = (local / 180) * Math.PI * 2;
  const drift = Math.sin(phase) * 12;
  const float = Math.cos(phase) * 4;
  const zoom = 1.05 + Math.sin(phase) * 0.018;

  return (
    <AbsoluteFill
      style={{
        overflow: "hidden",
        backgroundColor: scene.background,
        color: scene.ink,
        fontFamily: "'Noto Sans CJK KR', 'Noto Sans', sans-serif",
      }}
    >
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(circle at 18% 28%, ${scene.glow} 0 12%, transparent 34%), radial-gradient(circle at 82% 68%, ${scene.accentGlow} 0 10%, transparent 33%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: "6% 11%",
          border: `1px solid ${scene.inkHairline}`,
          borderRadius: 34,
          opacity: 0.72,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: "15%",
          right: "15%",
          top: "9%",
          bottom: "9%",
          opacity: 1,
          transform: `translateY(${float}px)`,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: "21%",
            top: "3%",
            width: "58%",
            height: "94%",
            overflow: "hidden",
            border: `2px solid ${scene.inkHairline}`,
            borderRadius: 30,
            background: scene.surface,
            boxShadow: `0 34px 90px ${scene.inkSoft}`,
          }}
        >
          <Img
            src={image}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: chapter === 1 ? "54% 50%" : chapter === 2 ? "48% 52%" : "50% 50%",
              transform: `translateX(${drift * 0.12}px) scale(${zoom})`,
            }}
          />
        </div>
        <div
          style={{
            position: "absolute",
            left: "2%",
            top: "23%",
            width: "27%",
            height: "54%",
            overflow: "hidden",
            border: `1px solid ${scene.inkHairline}`,
            borderRadius: 24,
            background: scene.surface,
            boxShadow: `0 22px 55px ${scene.inkSoft}`,
            transform: `translateX(${drift * 0.35}px) rotate(-2deg)`,
          }}
        >
          <Img
            src={image}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "14% 56%",
              transform: `scale(${1.28 + chapter * 0.012})`,
            }}
          />
        </div>
        <div
          style={{
            position: "absolute",
            right: "1%",
            top: "17%",
            width: "25%",
            height: "61%",
            overflow: "hidden",
            border: `1px solid ${scene.inkHairline}`,
            borderRadius: 24,
            background: scene.surface,
            boxShadow: `0 24px 60px ${scene.inkSoft}`,
            transform: `translateX(${drift * -0.3}px) rotate(2.4deg)`,
          }}
        >
          <Img
            src={image}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "86% 48%",
              transform: `scale(${1.31 + chapter * 0.01})`,
            }}
          />
        </div>
        <div
          style={{
            position: "absolute",
            left: "14%",
            bottom: "7%",
            display: "flex",
            gap: 10,
            padding: "10px 14px",
            borderRadius: 999,
            background: scene.surfaceGlass,
            boxShadow: `0 12px 32px ${scene.inkSoft}`,
          }}
        >
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              style={{
                width: dot === chapter % 3 ? 34 : 10,
                height: 10,
                borderRadius: 999,
                background: dot === chapter % 3 ? scene.accent : scene.inkSoft,
              }}
            />
          ))}
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: "12%",
          right: "12%",
          bottom: 18,
          height: 4,
          overflow: "hidden",
          borderRadius: 999,
          background: scene.inkFaint,
        }}
      >
        <div
          style={{
            width: `${((frame + 1) / 720) * 100}%`,
            height: "100%",
            borderRadius: 999,
            background: scene.accent,
          }}
        />
      </div>
    </AbsoluteFill>
  );
}
