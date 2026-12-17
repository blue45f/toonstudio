import type { WallStage } from "./manuscript-wall-model";

/** 원고 한 장의 컷 배치. 세로 웹툰 한 쪽을 다섯 칸으로 나눈다. */
const CUTS = [
  { x: 6, y: 6, w: 48, h: 26 },
  { x: 6, y: 36, w: 22, h: 30 },
  { x: 32, y: 36, w: 22, h: 30 },
  { x: 6, y: 70, w: 48, h: 22 },
] as const;

const STROKES = [
  "M12 24 q8 -10 16 -2 t16 -4",
  "M10 58 q6 -14 12 -4",
  "M36 60 l6 -12 l6 12",
  "M12 86 q10 -8 20 0 t18 -2",
] as const;

/**
 * 진행 상태를 글 대신 원고 그림으로 보여 준다.
 * 빈 종이(점선 칸) → 선(먹선) → 색(주황·군청) → 도장(붉은 동그라미).
 * 모양이 단계마다 달라 색을 구분하지 못해도 읽힌다.
 */
export function ManuscriptPageArt({ stage, className }: { readonly stage: WallStage; readonly className?: string }) {
  const drawn = stage !== "blank";
  const colored = stage === "color" || stage === "stamp";
  return (
    <svg viewBox="0 0 60 98" className={className} aria-hidden="true" focusable="false" data-stage={stage}>
      <rect x="0.75" y="0.75" width="58.5" height="96.5" rx="2" className="wall-art__paper" />
      {CUTS.map((cut, index) => (
        <rect key={index} x={cut.x} y={cut.y} width={cut.w} height={cut.h} rx="1"
          className={drawn ? "wall-art__cut" : "wall-art__cut wall-art__cut--empty"}
          {...(colored ? { "data-fill": index % 2 === 0 ? "orange" : "blue" } : {})} />
      ))}
      {drawn ? STROKES.map((path) => <path key={path} d={path} className="wall-art__ink" />) : null}
      {stage === "stamp" ? (
        <g className="wall-art__stamp" transform="rotate(-14 40 74)">
          <circle cx="40" cy="74" r="13" />
          <path d="M33 74 l5 5 l9 -10" />
        </g>
      ) : null}
    </svg>
  );
}
