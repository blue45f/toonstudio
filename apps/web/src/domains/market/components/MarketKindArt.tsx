import type { CSSProperties, ReactNode } from "react";

import type { MarketKindArtId } from "../models/market-kind-tiles";

import { cn } from "@/shared/lib/utils";
import "./market-kind-art.css";


const TONE_DOTS: readonly { readonly x: number; readonly y: number; readonly r: number; readonly i: number }[] = (() => {
  const dots: { x: number; y: number; r: number; i: number }[] = [];
  for (let col = 0; col < 14; col += 1) {
    for (let row = 0; row < 9; row += 1) {
      const x = 20 + col * 20 + (row % 2) * 10;
      const y = 20 + row * 20;
      const r = Math.max(0.6, 8.2 - col * 0.55 - Math.abs(row - 4) * 0.35);
      dots.push({ x, y, r: Math.round(r * 10) / 10, i: col });
    }
  }
  return dots;
})();

function Brush() {
  return (
    <>
      <g className="market-kind-art__reveal">
        <path
          className="market-kind-art__ink-fill"
          d="M28 150c22-6 40-30 62-58 26-33 52-54 84-52 28 2 40 24 64 22 14-1 26-8 36-18-6 16-20 30-38 33-26 5-40-18-64-18-26 0-46 22-70 52-24 30-44 46-74 39Z"
        />
        <path
          className="market-kind-art__spot-stroke"
          pathLength={1}
          d="M40 176c40-10 70-14 110-12s76 6 110-6"
        />
      </g>
      <circle className="market-kind-art__spot-fill market-kind-art__pop" cx="262" cy="40" r="9" />
      <circle className="market-kind-art__spot-fill market-kind-art__pop" cx="248" cy="58" r="4" />
    </>
  );
}

function Background() {
  return (
    <>
      <rect className="market-kind-art__blue-fill" x="0" y="0" width="300" height="74" opacity="0.28" />
      <g className="market-kind-art__lines">
        <path pathLength={1} d="M150 92 0 200M150 92 300 200M150 92V200" />
        <path pathLength={1} d="M18 30h70v170M88 30l40 46v124M212 20h70v180M212 20l-40 54v126" />
        <path pathLength={1} d="M30 58h44M30 86h44M30 114h44M30 142h44M226 50h44M226 80h44M226 110h44M226 140h44" />
      </g>
      <rect className="market-kind-art__spot-fill market-kind-art__pop" x="40" y="96" width="14" height="12" />
      <rect className="market-kind-art__spot-fill market-kind-art__pop" x="240" y="90" width="14" height="12" />
    </>
  );
}

function Figure() {
  return (
    <>
      <path className="market-kind-art__spot-fill market-kind-art__pop" d="M118 86c18-10 46-10 64 0l14 70c-28 12-64 12-92 0Z" />
      <g className="market-kind-art__lines">
        <circle pathLength={1} cx="150" cy="56" r="22" />
        <path pathLength={1} d="M130 44c6-16 28-22 44-8M128 50c-6 8-6 20 0 26M172 46c8 8 8 22 2 30" />
        <path pathLength={1} d="M150 78c-2 30 2 58 0 86M118 88c-12 22-22 40-34 58M182 88c14 18 28 30 46 34M136 160l-14 38M164 160l18 38" />
      </g>
      <path className="market-kind-art__blue-stroke" pathLength={1} d="M70 190c50-8 110-8 160 0" />
    </>
  );
}

function Tone() {
  return (
    <g className="market-kind-art__dots">
      {TONE_DOTS.map((dot) => (
        <circle
          key={`${dot.x}-${dot.y}`}
          cx={dot.x}
          cy={dot.y}
          r={dot.r}
          className={dot.i < 3 ? "market-kind-art__blue-fill" : "market-kind-art__ink-dot"}
          style={{ "--dot-i": dot.i } as CSSProperties}
        />
      ))}
    </g>
  );
}

function Balloon() {
  return (
    <>
      <path
        className="market-kind-art__spot-fill market-kind-art__pop"
        d="m196 30 14 22 24-12-4 26 26 6-20 18 16 20-26 2 2 26-22-14-14 22-10-24-24 10 6-26-24-8 22-14-12-22 26 2-2-26 22 14Z"
      />
      <g className="market-kind-art__lines">
        <path className="market-kind-art__paper-fill" pathLength={1} d="M40 108c0-34 36-58 80-58s80 24 80 58-36 58-80 58c-10 0-20-1-28-4l-34 24 10-34c-18-11-28-27-28-44Z" />
        <path pathLength={1} d="M84 100h72M84 120h52" />
      </g>
    </>
  );
}

function Model() {
  return (
    <>
      <path className="market-kind-art__spot-fill market-kind-art__pop" d="M150 104 214 70v76l-64 36Z" />
      <path className="market-kind-art__blue-fill market-kind-art__pop" d="M150 104 86 70v76l64 36Z" opacity="0.5" />
      <g className="market-kind-art__lines">
        <path pathLength={1} d="M150 36 214 70 150 104 86 70Z" />
        <path pathLength={1} d="M86 70v76l64 36 64-36V70M150 104v78" />
      </g>
      <path className="market-kind-art__dash" d="M86 146 150 112l64 34M150 36v76" />
      <path className="market-kind-art__blue-stroke" pathLength={1} d="M40 190h220" />
    </>
  );
}

const ART: Record<MarketKindArtId, () => ReactNode> = {
  brush: Brush,
  background: Background,
  figure: Figure,
  tone: Tone,
  balloon: Balloon,
  model: Model,
};

/**
 * 종류마다 실제로 그은 선 한 장. 가리키거나 초점이 오면 선이 다시 그어진다.
 * 종이와 먹은 화면 테마와 상관없이 같은 인쇄 잉크를 쓴다.
 */
export function MarketKindArt({ kind, className }: { readonly kind: MarketKindArtId; readonly className?: string }) {
  const Art = ART[kind];
  return (
    <svg
      className={cn("market-kind-art", className)}
      data-kind={kind}
      viewBox="0 0 300 200"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      <rect className="market-kind-art__paper" width="300" height="200" />
      <Art />
    </svg>
  );
}

const STROKES: Record<MarketKindArtId, string> = {
  brush: "M8 52c26-14 46-30 74-30s40 20 70 14 34-22 40-28",
  background: "M100 10 10 56M100 10l90 46M100 10v46M30 14h20v42M150 14h20v42",
  figure: "M100 8a8 8 0 1 0 0.1 0M100 18c-2 12 0 22 0 30M82 28l18-6 18 6M100 48l-10 10M100 48l12 10",
  tone: "M10 40c20-20 40 20 60 0s40 20 60 0 40 20 60 0",
  balloon: "M30 30c0-14 22-24 50-24s50 10 50 24-22 24-50 24c-6 0-12 0-17-2l-21 12 6-14c-11-5-18-12-18-20Z",
  model: "M100 6 140 26 100 46 60 26ZM60 26v24l40 20 40-20V26M100 46v24",
};

/** 실제 소재 표지 위에, 가리키거나 길게 누르면 그 종류의 선 하나가 그어진다. */
export function MarketKindStroke({ kind }: { readonly kind: MarketKindArtId }) {
  return (
    <svg className="market-kind-stroke" data-kind={kind} viewBox="0 0 200 70" aria-hidden="true" focusable="false">
      <path pathLength={1} d={STROKES[kind]} />
    </svg>
  );
}
