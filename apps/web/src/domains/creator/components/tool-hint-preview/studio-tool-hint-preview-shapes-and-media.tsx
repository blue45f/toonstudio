import { COLOR, previewVariantMatches } from "./studio-tool-hint-preview-shared";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { ReactElement } from "react";

/**
 * Shape, text, speech-bubble, image, and reference previews.
 *
 * Moved verbatim out of `StudioToolHintPreview.tsx`; every preview stays a pure
 * component whose props are its only inputs.
 */
function ShapePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <path
        d="M50 68 63 28l55-4 17 44-16 9-59-3Z"
        fill="none"
        stroke={COLOR.fg3}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        opacity={animate ? ".55" : ".2"}
      >
        {animate ? (
          <animate attributeName="opacity" dur="2.9s" values=".55; .55; .12; .12" keyTimes="0; .28; .5; 1" repeatCount="indefinite" />
        ) : null}
      </path>
      <rect
        x="57"
        y="26"
        width="72"
        height="48"
        rx="7"
        fill={COLOR.accentSoft}
        stroke={COLOR.accent}
        strokeDasharray="246"
        strokeDashoffset={animate ? "246" : "0"}
        strokeWidth="2.5"
      >
        {animate ? (
          <animate attributeName="stroke-dashoffset" dur="2.9s" values="246; 246; 0; 0" keyTimes="0; .3; .62; 1" repeatCount="indefinite" />
        ) : null}
      </rect>
      <path d="m149 68 7 18 4-7 7 6 4-4-7-6 7-4Z" fill={COLOR.fg} stroke={COLOR.canvas} strokeLinejoin="round" strokeWidth="2">
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="translate"
            dur="2.9s"
            values="-20 -42; 0 0; 0 0"
            keyTimes="0; .54; 1"
            calcMode="spline"
            keySplines=".16 1 .3 1; .16 1 .3 1"
            repeatCount="indefinite"
          />
        ) : null}
      </path>
    </>
  );
}

type DirectShapeKind =
  | "line"
  | "rect"
  | "ellipse"
  | "star"
  | "arrow"
  | "triangle"
  | "polygon";

function directShapeKindFromVariant(variant: string): DirectShapeKind | null {
  const kinds = [
    "line",
    "rect",
    "ellipse",
    "star",
    "arrow",
    "triangle",
    "polygon",
  ] as const;
  return kinds.find((kind) => previewVariantMatches(variant, kind)) ?? null;
}

/** Direct vector-shape drawing, deliberately distinct from Smart Shape's scribble correction. */
export function DirectShapePreview({
  animate,
  variant,
}: {
  animate: boolean;
  variant: string;
}): ReactElement {
  const shapeKind = directShapeKindFromVariant(variant);
  if (shapeKind) {
    const shapes: Record<
      DirectShapeKind,
      Readonly<{
        d: string;
        startX: number;
        startY: number;
        endX: number;
        endY: number;
        dashLength: number;
        fill: boolean;
      }>
    > = {
      line: {
        d: "M57 75 159 29",
        startX: 57,
        startY: 75,
        endX: 159,
        endY: 29,
        dashLength: 112,
        fill: false,
      },
      rect: {
        d: "M58 30H158V76H58Z",
        startX: 58,
        startY: 30,
        endX: 158,
        endY: 76,
        dashLength: 292,
        fill: true,
      },
      ellipse: {
        d: "M58 53a50 27 0 1 0 100 0 50 27 0 1 0-100 0",
        startX: 58,
        startY: 26,
        endX: 158,
        endY: 80,
        dashLength: 248,
        fill: true,
      },
      star: {
        d: "m108 20 10 22 24-3-18 17 9 23-25-12-25 12 9-23-18-17 24 3Z",
        startX: 74,
        startY: 20,
        endX: 142,
        endY: 79,
        dashLength: 260,
        fill: true,
      },
      arrow: {
        d: "M54 45h70V29l39 24-39 24V61H54Z",
        startX: 54,
        startY: 29,
        endX: 163,
        endY: 77,
        dashLength: 294,
        fill: false,
      },
      triangle: {
        d: "M108 21 162 79H54Z",
        startX: 54,
        startY: 21,
        endX: 162,
        endY: 79,
        dashLength: 214,
        fill: true,
      },
      polygon: {
        d: "M64 40 101 20 150 34 162 68 122 84 72 73Z",
        startX: 64,
        startY: 20,
        endX: 162,
        endY: 84,
        dashLength: 246,
        fill: true,
      },
    };
    const shape = shapes[shapeKind];
    return (
      <>
        <rect
          x="40"
          y="14"
          width="136"
          height="76"
          rx="7"
          fill={COLOR.canvas}
          stroke={COLOR.lineStrong}
        />
        <path
          d={shape.d}
          fill={shape.fill ? COLOR.accentSoft : "none"}
          stroke={COLOR.fg3}
          strokeWidth="5"
          opacity=".16"
        />
        {shapeKind === "line" ? (
          <path
            d={shape.d}
            data-preview-operation={`shape-${shapeKind}`}
            fill="none"
            stroke={COLOR.accent}
            strokeDasharray={shape.dashLength}
            strokeDashoffset={animate ? shape.dashLength : 0}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.5"
          >
            {animate ? (
              <animate
                attributeName="stroke-dashoffset"
                dur="2.6s"
                values={`${shape.dashLength};0;0`}
                keyTimes="0;.7;1"
                repeatCount="indefinite"
              />
            ) : null}
          </path>
        ) : (
          <g transform={`translate(${shape.startX} ${shape.startY})`}>
            <g transform={animate ? "scale(.04 .04)" : "scale(1 1)"}>
              <g transform={`translate(${-shape.startX} ${-shape.startY})`}>
                <path
                  d={shape.d}
                  data-preview-operation={`shape-${shapeKind}`}
                  fill={shape.fill ? COLOR.accentSoft : "none"}
                  stroke={COLOR.accent}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
              {animate ? (
                <animateTransform
                  attributeName="transform"
                  type="scale"
                  dur="2.6s"
                  values=".04 .04;1 1;1 1;.04 .04"
                  keyTimes="0;.7;.86;1"
                  repeatCount="indefinite"
                />
              ) : null}
            </g>
          </g>
        )}
        {shapeKind !== "line" ? (
          <rect
            x={shape.startX}
            y={shape.startY}
            width={shape.endX - shape.startX}
            height={shape.endY - shape.startY}
            rx="3"
            fill="none"
            stroke={COLOR.fg3}
            strokeDasharray="4 4"
            strokeWidth="1"
            opacity=".36"
          />
        ) : null}
        <g
          transform={animate ? undefined : `translate(${shape.endX} ${shape.endY})`}
        >
          <path
            d="m0 0 7 18 4-7 7 6 4-4-7-6 7-4Z"
            fill={COLOR.fg}
            stroke={COLOR.canvas}
            strokeLinejoin="round"
            strokeWidth="2"
          />
          {animate ? (
            <animateMotion
              dur="2.6s"
              path={`M${shape.startX} ${shape.startY} ${shape.endX} ${shape.endY}`}
              keyPoints="0;1;1"
              keyTimes="0;.7;1"
              repeatCount="indefinite"
            />
          ) : null}
        </g>
      </>
    );
  }

  return (
    <>
      <rect x="40" y="18" width="136" height="68" rx="7" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
      <path d="M58 71V35h52v36Z" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2.5" />
      <ellipse cx="141" cy="53" rx="22" ry="18" fill={COLOR.raised} stroke={COLOR.cool} strokeWidth="2" />
      <path
        d="M58 35h52v36H58Z"
        fill="none"
        stroke={COLOR.fg}
        strokeDasharray="176"
        strokeDashoffset={animate ? "176" : "0"}
        strokeWidth="1.5"
      >
        {animate ? (
          <animate
            attributeName="stroke-dashoffset"
            dur="2.7s"
            values="176;0;0"
            keyTimes="0;.68;1"
            repeatCount="indefinite"
          />
        ) : null}
      </path>
      <g transform={animate ? undefined : "translate(110 71)"}>
        <path d="m0 0 7 18 4-7 7 6 4-4-7-6 7-4Z" fill={COLOR.fg} stroke={COLOR.canvas} strokeLinejoin="round" strokeWidth="2" />
        {animate ? (
          <animateMotion
            dur="2.7s"
            path="M58 35H110V71H58V35"
            keyPoints="0;1;1"
            keyTimes="0;.68;1"
            repeatCount="indefinite"
          />
        ) : null}
      </g>
    </>
  );
}

export function TextPreview({ animate, clipId }: { animate: boolean; clipId: string }): ReactElement {
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect x="49" y="25" width={animate ? "0" : "102"} height="54">
            {animate ? (
              <animate attributeName="width" dur="2.8s" values="0; 0; 102; 102" keyTimes="0; .15; .65; 1" repeatCount="indefinite" />
            ) : null}
          </rect>
        </clipPath>
      </defs>
      <rect x="42" y="20" width="120" height="61" rx="5" fill={COLOR.canvas} stroke={COLOR.lineStrong} strokeDasharray="4 3" />
      <g clipPath={`url(#${clipId})`}>
        <text
          x="52"
          y="61"
          fill={COLOR.fg}
          fontFamily="var(--font-sans, sans-serif)"
          fontSize="29"
          fontWeight="750"
        >
          {translateBilingualPair("studio.toolHintPicture", "웹툰", "Toon")}
        </text>
        <path d="M52 69h78" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2" />
      </g>
      <rect x={animate ? "51" : "133"} y="31" width="2" height="37" rx="1" fill={COLOR.accent}>
        {animate ? (
          <>
            <animate attributeName="x" dur="2.8s" values="51; 51; 133; 133" keyTimes="0; .15; .65; 1" repeatCount="indefinite" />
            <animate attributeName="opacity" dur=".8s" values="1; 1; .18; .18; 1" keyTimes="0; .45; .5; .95; 1" repeatCount="indefinite" />
          </>
        ) : null}
      </rect>
      <path d="M173 28v12M167 34h12" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2" />
    </>
  );
}

export function BubblePreview({ animate, variant }: { animate: boolean; variant: string }): ReactElement {
  const openLibrary = previewVariantMatches(variant, "open-library");
  const fitText = previewVariantMatches(variant, "fit-text");
  if (openLibrary) {
    return (
      <g data-preview-operation="bubble-open-library">
        <rect x="34" y="14" width="148" height="77" rx="9" fill={COLOR.canvas} stroke={COLOR.lineStrong} strokeWidth="1.5" />
        <path d="M45 28h56M45 35h37" stroke={COLOR.fg3} strokeLinecap="round" strokeWidth="2" />
        {[
          "M45 49h34c5 0 8 3 8 7v7c0 4-3 7-8 7H63l-8 8 2-8H45c-5 0-8-3-8-7v-7c0-4 3-7 8-7Z",
          "M98 47h31c7 0 11 5 11 11s-4 11-11 11h-13l-9 9 2-9H98c-7 0-11-5-11-11s4-11 11-11Z",
          "M148 49h22c6 0 10 4 10 10v3c0 6-4 10-10 10h-8l-7 7 1-7h-8c-6 0-10-4-10-10v-3c0-6 4-10 10-10Z",
        ].map((path, index) => (
          <path
            key={path}
            d={path}
            fill={index === 1 ? COLOR.accentSoft : COLOR.card}
            stroke={index === 1 ? COLOR.accent : COLOR.fg2}
            strokeWidth={index === 1 ? "2" : "1.4"}
            opacity={animate && index === 1 ? ".42" : "1"}
          >
            {animate && index === 1 ? <animate attributeName="opacity" dur="1.8s" values=".4;1;.4" repeatCount="indefinite" /> : null}
          </path>
        ))}
        <path d="M166 20v15m-7-7 7 7 7-7" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
      </g>
    );
  }
  if (fitText) {
    return (
      <g data-preview-operation="bubble-fit-text">
        <path
          d="M48 25h120c8 0 14 6 14 14v35c0 8-6 14-14 14H101L82 99l5-11H48c-8 0-14-6-14-14V39c0-8 6-14 14-14Z"
          fill={COLOR.canvas}
          stroke={COLOR.fg3}
          strokeDasharray="4 3"
          strokeWidth="1.5"
          opacity=".42"
        />
        <g transform={animate ? undefined : "translate(0 10) scale(1 .78)"}>
          <path d="M48 25h120c8 0 14 6 14 14v35c0 8-6 14-14 14H101L82 99l5-11H48c-8 0-14-6-14-14V39c0-8 6-14 14-14Z" fill={COLOR.card} stroke={COLOR.accent} strokeWidth="2">
            {animate ? <animateTransform attributeName="transform" type="translate" dur="2.8s" values="0 0;0 10;0 10;0 0" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
          </path>
          {animate ? <animateTransform attributeName="transform" type="scale" additive="sum" dur="2.8s" values="1 1;1 .78;1 .78;1 1" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
        </g>
        <path d="M64 43h82M64 54h69M64 65h78" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2.4" />
        <path d="M190 31v48m0-48-6 7m6-7 6 7m-6 41-6-7m6 7 6-7" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
      </g>
    );
  }
  return (
    <g data-preview-operation="bubble-add">
      <path
        d="M44 31c0-9 8-16 18-16h87c11 0 19 7 19 16v27c0 9-8 16-19 16H94L76 86l4-12H62c-10 0-18-7-18-16Z"
        fill={COLOR.fg}
        stroke={COLOR.lineStrong}
        strokeLinejoin="round"
        strokeWidth="2"
        transform={animate ? undefined : "scale(1)"}
      >
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="scale"
            additive="sum"
            dur="2.8s"
            values=".94; 1; 1; .94"
            keyTimes="0; .22; .82; 1"
            calcMode="spline"
            keySplines=".16 1 .3 1; .16 1 .3 1; .16 1 .3 1"
            repeatCount="indefinite"
          />
        ) : null}
      </path>
      <g fill={COLOR.canvas}>
        {[81, 106, 131].map((cx, index) => (
          <circle key={cx} cx={cx} cy="46" r="5" opacity={animate ? ".28" : "1"}>
            {animate ? (
              <animate
                attributeName="opacity"
                dur="1.4s"
                begin={`${index * 0.16}s`}
                values=".28; 1; .28"
                keyTimes="0; .38; 1"
                repeatCount="indefinite"
              />
            ) : null}
          </circle>
        ))}
      </g>
      <path d="M177 22v11M171.5 27.5h11" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2" />
    </g>
  );
}

export function ImagePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <g data-preview-motion={animate ? "image" : undefined}>
        <rect x="49" y="17" width="108" height="69" rx="6" fill={COLOR.canvas} stroke={COLOR.fg2} strokeWidth="2" />
        <circle cx="75" cy="39" r="8" fill={COLOR.accent} opacity=".92" />
        <path d="m54 76 28-28 18 17 14-13 38 24Z" fill={COLOR.cool} opacity=".58" />
        <path d="m54 76 28-28 18 17" fill="none" stroke={COLOR.fg} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
        <path d="m100 65 14-13 38 24" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="translate"
            dur="3s"
            values="0 5; 0 0; 0 0; 0 5"
            keyTimes="0; .28; .78; 1"
            calcMode="spline"
            keySplines=".16 1 .3 1; .16 1 .3 1; .16 1 .3 1"
            repeatCount="indefinite"
          />
        ) : null}
      </g>
      <g fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2">
        <path d="M42 31V12h19M164 12h19v19M183 72v19h-19M61 91H42V72" />
      </g>
    </>
  );
}

export function ShapeKindPreview({
  animate,
  kind,
  variant = "",
}: {
  animate: boolean;
  kind: "smart" | "rect" | "ellipse";
  variant?: string;
}): ReactElement {
  if (kind === "smart") {
    const disable = previewVariantMatches(variant, "disable");
    if (!disable) return <ShapePreview animate={animate} />;
    return (
      <g data-preview-operation="disable-smart-shape">
        <path d="M50 68 63 28l55-4 17 44-16 9-59-3Z" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        <rect x="57" y="26" width="72" height="48" rx="7" fill={COLOR.accentSoft} stroke={COLOR.fg3} strokeDasharray="5 4" strokeWidth="2" opacity={animate ? ".82" : ".14"}>
          {animate ? <animate attributeName="opacity" dur="2.7s" values=".82;.12;.12;.82" keyTimes="0;.4;.74;1" repeatCount="indefinite" /> : null}
        </rect>
        <path d="M145 29 174 58m0-29-29 29" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="3" />
        <path d="m151 68 7 18 4-7 7 6 4-4-7-6 7-4Z" fill={COLOR.fg} stroke={COLOR.canvas} strokeLinejoin="round" strokeWidth="2">
          {animate ? <animateTransform attributeName="transform" type="translate" dur="2.7s" values="0 -30;0 0;0 0;0 -30" keyTimes="0;.4;.74;1" repeatCount="indefinite" /> : null}
        </path>
      </g>
    );
  }
  return (
    <>
      <path d="M54 72 70 29l47-7 43 28-25 32-61-3Z" fill="none" stroke={COLOR.fg3} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" opacity=".45" />
      {kind === "rect" ? (
        <rect x="62" y="25" width="92" height="57" rx="5" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeDasharray="298" strokeDashoffset={animate ? "298" : "0"} strokeWidth="2.5">
          {animate ? <animate attributeName="stroke-dashoffset" dur="2.8s" values="298;0;0" keyTimes="0;.72;1" repeatCount="indefinite" /> : null}
        </rect>
      ) : (
        <ellipse cx="108" cy="53" rx="48" ry="30" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeDasharray="248" strokeDashoffset={animate ? "248" : "0"} strokeWidth="2.5">
          {animate ? <animate attributeName="stroke-dashoffset" dur="2.8s" values="248;0;0" keyTimes="0;.72;1" repeatCount="indefinite" /> : null}
        </ellipse>
      )}
      <path d="m164 68 7 18 4-7 7 6 4-4-7-6 7-4Z" fill={COLOR.fg} stroke={COLOR.canvas} strokeLinejoin="round" strokeWidth="2" />
    </>
  );
}

export function ShapeFillPreview({
  animate,
  variant,
}: {
  animate: boolean;
  variant: string;
}): ReactElement {
  const disable = previewVariantMatches(variant, "disable");
  const fillStart = disable ? ".34" : ".06";
  const fillEnd = disable ? ".06" : ".34";
  const dropStart = disable ? ".9" : ".2";
  const dropEnd = disable ? ".2" : ".9";
  return (
    <g data-preview-operation={disable ? "disable-shape-fill" : "enable-shape-fill"}>
      <rect x="47" y="23" width="83" height="60" rx="8" fill={COLOR.canvas} stroke={COLOR.accent} strokeWidth="2.5" />
      <rect x="49.5" y="25.5" width="78" height="55" rx="5.5" fill={COLOR.accent} opacity={animate ? fillStart : fillEnd}>
        {animate ? <animate attributeName="opacity" dur="2.7s" values={`${fillStart};${fillEnd};${fillEnd};${fillStart}`} keyTimes="0;.35;.72;1" repeatCount="indefinite" /> : null}
      </rect>
      <path d="m144 27 22 22-13 13-22-22Z" fill={COLOR.fg2} stroke={COLOR.canvas} strokeWidth="2" />
      <path d="m143 50 15 15" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="5" />
      <path d="M154 69c0 7-5 12-11 12s-11-5-11-12c0-5 7-15 11-20 4 5 11 15 11 20Z" fill={COLOR.accent} opacity={animate ? dropStart : dropEnd}>
        {animate ? <animate attributeName="opacity" dur="2.7s" values={`${dropStart};${dropEnd};${dropEnd};${dropStart}`} keyTimes="0;.35;.72;1" repeatCount="indefinite" /> : null}
      </path>
      {disable ? <path d="M132 49 156 80" stroke={COLOR.fg} strokeLinecap="round" strokeWidth="2.5" /> : null}
      <path d="M59 37h59M59 69h59" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="1.5" opacity=".45" />
    </g>
  );
}

export function ReferencePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <rect x="35" y="18" width="91" height="69" rx="7" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
      <path d="m41 78 23-24 15 14 12-10 29 20" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
      <g transform={animate ? undefined : "translate(0 -4)"}>
        <rect x="118" y="12" width="65" height="78" rx="8" fill={COLOR.raised} stroke={COLOR.accent} strokeWidth="2" />
        <circle cx="139" cy="35" r="9" fill={COLOR.accent} opacity=".8" />
        <path d="M128 75c3-17 12-25 24-25s20 8 22 25" fill={COLOR.cool} opacity=".7" />
        <path d="M126 22h18M126 81h27" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2" />
        {animate ? <animateTransform attributeName="transform" type="translate" dur="2.8s" values="12 5;0 -4;0 -4;12 5" keyTimes="0;.35;.76;1" repeatCount="indefinite" /> : null}
      </g>
      <path d="M105 45h19m-6-6 6 6-6 6" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
    </>
  );
}
