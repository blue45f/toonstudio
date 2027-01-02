import { COLOR, previewVariantMatches } from "./studio-tool-hint-preview-shared";

import type { ReactElement } from "react";

/**
 * Core drawing tool previews (selection handle, ink, erase, fill, eyedropper,
 * pixel ink, smudge, liquify, lasso fill, line-art toggle).
 *
 * Moved verbatim out of `StudioToolHintPreview.tsx`; every preview stays a pure
 * component whose props are its only inputs.
 */
export function SelectionPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <g data-preview-motion={animate ? "select" : undefined}>
        <path
          d="M66 29c14-7 35-4 44 9 7 10 4 24-8 31-13 8-34 5-42-7-7-10-4-26 6-33Z"
          fill={COLOR.accentSoft}
          stroke={COLOR.accent}
          strokeWidth="2"
        />
        <rect
          x="53"
          y="20"
          width="72"
          height="59"
          rx="2"
          fill="none"
          stroke={COLOR.fg2}
          strokeDasharray="4 3"
          strokeWidth="1.25"
        />
        {[
          [53, 20],
          [89, 20],
          [125, 20],
          [53, 49.5],
          [125, 49.5],
          [53, 79],
          [89, 79],
          [125, 79],
        ].map(([x, y]) => (
          <rect
            key={`${x}-${y}`}
            x={x - 2.5}
            y={y - 2.5}
            width="5"
            height="5"
            rx="1"
            fill={COLOR.canvas}
            stroke={COLOR.accent}
            strokeWidth="1.25"
          />
        ))}
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="translate"
            dur="2.8s"
            values="0 0; 9 -3; 9 -3; 0 0"
            keyTimes="0; .34; .72; 1"
            calcMode="spline"
            keySplines=".16 1 .3 1; .16 1 .3 1; .16 1 .3 1"
            repeatCount="indefinite"
          />
        ) : null}
      </g>
      <path
        d="m138 63 7 20 4.5-7.5 8 7 4-4-8-7 8-4.5-23.5-4Z"
        fill={COLOR.fg}
        stroke={COLOR.canvas}
        strokeLinejoin="round"
        strokeWidth="2"
      >
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="translate"
            dur="2.8s"
            values="13 8; 0 0; 0 0; 13 8"
            keyTimes="0; .34; .72; 1"
            calcMode="spline"
            keySplines=".16 1 .3 1; .16 1 .3 1; .16 1 .3 1"
            repeatCount="indefinite"
          />
        ) : null}
      </path>
    </>
  );
}

export function InkPreview({ animate }: { animate: boolean }): ReactElement {
  const strokePath = "M38 65c20-25 31 17 48-8 14-21 28-27 41-10 12 15 27 13 43-7";

  return (
    <>
      <path
        d={strokePath}
        fill="none"
        stroke={COLOR.lineStrong}
        strokeLinecap="round"
        strokeWidth="1.5"
        opacity=".35"
      />
      <path
        d={strokePath}
        fill="none"
        stroke={COLOR.accent}
        strokeDasharray="178"
        strokeDashoffset={animate ? "178" : "0"}
        strokeLinecap="round"
        strokeWidth="4.5"
      >
        {animate ? (
          <animate
            attributeName="stroke-dashoffset"
            dur="2.6s"
            values="178; 0; 0"
            keyTimes="0; .72; 1"
            calcMode="spline"
            keySplines=".16 1 .3 1; .16 1 .3 1"
            repeatCount="indefinite"
          />
        ) : null}
      </path>
      <g transform={animate ? undefined : "translate(170 40) rotate(-18)"}>
        <path
          d="M-7-13 7-13 5 7 0 14-5 7Z"
          fill={COLOR.fg2}
          stroke={COLOR.canvas}
          strokeLinejoin="round"
          strokeWidth="2"
        />
        <path d="M0 14 5 7h-10Z" fill={COLOR.accent} />
        {animate ? (
          <>
            <animateMotion
              dur="2.6s"
              path={strokePath}
              rotate="auto"
              keyPoints="0; 1; 1"
              keyTimes="0; .72; 1"
              calcMode="spline"
              keySplines=".16 1 .3 1; .16 1 .3 1"
              repeatCount="indefinite"
            />
            <animateTransform
              attributeName="transform"
              additive="sum"
              type="rotate"
              values="-18; -18"
              dur="2.6s"
              repeatCount="indefinite"
            />
          </>
        ) : null}
      </g>
    </>
  );
}

export function ErasePreview({ animate }: { animate: boolean }): ReactElement {
  const strokePath = "M40 59c27-18 42 18 65-2 20-17 36 3 62-17";

  return (
    <>
      <path
        d={strokePath}
        fill="none"
        stroke={COLOR.accent}
        strokeLinecap="round"
        strokeWidth="7"
        opacity=".9"
      />
      <path
        d={strokePath}
        fill="none"
        stroke={COLOR.card}
        strokeDasharray="190"
        strokeDashoffset={animate ? "190" : "74"}
        strokeLinecap="round"
        strokeWidth="9"
      >
        {animate ? (
          <animate
            attributeName="stroke-dashoffset"
            dur="2.8s"
            values="190; 18; 18"
            keyTimes="0; .7; 1"
            calcMode="spline"
            keySplines=".16 1 .3 1; .16 1 .3 1"
            repeatCount="indefinite"
          />
        ) : null}
      </path>
      <path
        d={strokePath}
        fill="none"
        stroke={COLOR.lineStrong}
        strokeDasharray="2 6"
        strokeLinecap="round"
        strokeWidth="1.5"
        opacity=".45"
      />
      <g transform={animate ? undefined : "translate(108 54) rotate(-16)"}>
        <rect
          x="-11"
          y="-8"
          width="22"
          height="16"
          rx="4"
          fill={COLOR.fg2}
          stroke={COLOR.canvas}
          strokeWidth="2"
        />
        <path d="M0-8h7a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H0Z" fill={COLOR.accent} />
        {animate ? (
          <>
            <animateMotion
              dur="2.8s"
              path={strokePath}
              rotate="auto"
              keyPoints="0; .92; .92"
              keyTimes="0; .7; 1"
              calcMode="spline"
              keySplines=".16 1 .3 1; .16 1 .3 1"
              repeatCount="indefinite"
            />
            <animateTransform
              attributeName="transform"
              additive="sum"
              type="rotate"
              values="-16; -16"
              dur="2.8s"
              repeatCount="indefinite"
            />
          </>
        ) : null}
      </g>
    </>
  );
}

export function FillPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <path
        d="M56 30c13-11 43-11 55 2 10 11 7 20 20 25 12 4 11 17-1 22-15 6-28-2-42 0-18 2-39-5-38-22 1-11-4-18 6-27Z"
        fill={COLOR.raised}
        stroke={COLOR.fg2}
        strokeLinejoin="round"
        strokeWidth="2"
      />
      <path
        d="M57 31c13-10 41-10 52 2 10 11 7 21 20 25 10 4 10 14-1 18-14 6-27-1-40 1-17 2-36-5-35-20 0-11-4-17 4-26Z"
        fill={COLOR.accent}
        opacity={animate ? ".08" : ".82"}
      >
        {animate ? (
          <animate
            attributeName="opacity"
            dur="2.5s"
            values=".08; .08; .82; .82"
            keyTimes="0; .28; .48; 1"
            repeatCount="indefinite"
          />
        ) : null}
      </path>
      <g transform="translate(150 34) rotate(-28)">
        <path
          d="m-12-5 17-8 10 21-17 8Z"
          fill={COLOR.fg2}
          stroke={COLOR.canvas}
          strokeLinejoin="round"
          strokeWidth="2"
        />
        <path d="M3-12 9-15l10 21-6 3Z" fill={COLOR.accent} />
        <path d="m-2 16 10 5 7-13Z" fill={COLOR.cool} opacity=".8" />
      </g>
      <circle cx="119" cy="50" r={animate ? "2" : "13"} fill="none" stroke={COLOR.fg} strokeWidth="1.5" opacity={animate ? "0" : ".35"}>
        {animate ? (
          <>
            <animate attributeName="r" dur="2.5s" values="2; 2; 15; 15" keyTimes="0; .27; .48; 1" repeatCount="indefinite" />
            <animate attributeName="opacity" dur="2.5s" values="0; .65; 0; 0" keyTimes="0; .27; .48; 1" repeatCount="indefinite" />
          </>
        ) : null}
      </circle>
    </>
  );
}

export function SamplePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      {[COLOR.cool, COLOR.accent, COLOR.fg2].map((fill, index) => (
        <circle
          key={fill}
          cx={54 + index * 30}
          cy="53"
          r="13"
          fill={fill}
          opacity={index === 1 ? ".95" : ".72"}
          stroke={index === 1 ? COLOR.fg : COLOR.lineStrong}
          strokeWidth={index === 1 ? "2" : "1"}
        />
      ))}
      <circle cx="84" cy="53" r="19" fill="none" stroke={COLOR.accent} strokeWidth="1.5" opacity={animate ? ".2" : ".55"}>
        {animate ? (
          <animate attributeName="r" dur="2.7s" values="15; 15; 21; 15" keyTimes="0; .4; .62; 1" repeatCount="indefinite" />
        ) : null}
      </circle>
      <g transform={animate ? undefined : "translate(113 36) rotate(-38)"}>
        <path d="M-3-18h6V6h-6Z" fill={COLOR.fg2} stroke={COLOR.canvas} strokeWidth="1.5" />
        <path d="m-5 6 10 0-5 12Z" fill={COLOR.accent} stroke={COLOR.canvas} strokeLinejoin="round" strokeWidth="1.5" />
        <rect x="-7" y="-22" width="14" height="6" rx="2" fill={COLOR.raised} stroke={COLOR.fg2} strokeWidth="1.5" />
        {animate ? (
          <>
            <animateTransform
              attributeName="transform"
              type="translate"
              dur="2.7s"
              values="147 30; 112 36; 112 36; 147 30"
              keyTimes="0; .36; .68; 1"
              calcMode="spline"
              keySplines=".16 1 .3 1; .16 1 .3 1; .16 1 .3 1"
              repeatCount="indefinite"
            />
            <animateTransform
              attributeName="transform"
              additive="sum"
              type="rotate"
              values="-38; -38"
              dur="2.7s"
              repeatCount="indefinite"
            />
          </>
        ) : null}
      </g>
      <rect x="153" y="34" width="29" height="38" rx="5" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
      <rect x="158" y="39" width="19" height="28" rx="3" fill={COLOR.accent}>
        {animate ? (
          <animate attributeName="opacity" dur="2.7s" values=".25; .25; 1; 1" keyTimes="0; .38; .52; 1" repeatCount="indefinite" />
        ) : null}
      </rect>
    </>
  );
}

export function PixelInkPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <g stroke={COLOR.line} strokeWidth="1" opacity=".7">
        {Array.from({ length: 7 }, (_, index) => <path key={`v-${index}`} d={`M${55 + index * 16} 20v64`} />)}
        {Array.from({ length: 5 }, (_, index) => <path key={`h-${index}`} d={`M55 ${20 + index * 16}h96`} />)}
      </g>
      <path d="M63 76h16V60h16V52h16V36h32" fill="none" stroke={COLOR.accent} strokeDasharray="112" strokeDashoffset={animate ? "112" : "0"} strokeLinecap="square" strokeLinejoin="miter" strokeWidth="7">
        {animate ? <animate attributeName="stroke-dashoffset" dur="2.6s" values="112;0;0" keyTimes="0;.7;1" repeatCount="indefinite" /> : null}
      </path>
      <path d="m154 25 21 21-13 13-21-21Z" fill={COLOR.fg2} stroke={COLOR.canvas} strokeWidth="2" />
      <rect x="138" y="35" width="10" height="10" fill={COLOR.accent} />
    </>
  );
}

export function SmudgePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <circle cx="76" cy="52" r="28" fill={COLOR.accent} opacity=".72" />
      <circle cx="133" cy="52" r="28" fill={COLOR.cool} opacity=".68" />
      <path d="M80 37c18 15 34-13 49 2M78 52c19 15 35-14 54 2M82 67c18 12 33-11 47 0" fill="none" stroke={COLOR.fg} strokeLinecap="round" strokeWidth="4" opacity=".78">
        {animate ? <animate attributeName="d" dur="2.4s" values="M80 37c18 15 34-13 49 2M78 52c19 15 35-14 54 2M82 67c18 12 33-11 47 0;M76 37c24-13 38 15 57 0M80 52c20-13 35 14 49 0M77 67c24-11 38 12 56 0;M80 37c18 15 34-13 49 2M78 52c19 15 35-14 54 2M82 67c18 12 33-11 47 0" repeatCount="indefinite" /> : null}
      </path>
      <g transform={animate ? undefined : "translate(145 30)"}>
        <path d="m0 0 24 8-12 8Z" fill={COLOR.fg2} stroke={COLOR.canvas} strokeWidth="2" />
        {animate ? <animateMotion dur="2.4s" path="M145 30C119 70 91 27 68 64" repeatCount="indefinite" /> : null}
      </g>
    </>
  );
}

export function LiquifyPreview({ animate }: { animate: boolean }): ReactElement {
  const straight = "M51 28H165M51 44H165M51 60H165M51 76H165";
  const warped = "M51 28c35 0 35 18 57 18s26-18 57-18M51 44c30 0 37 18 58 18s27-18 56-18M51 60c30 0 36-18 57-18s29 18 57 18M51 76c35 0 34-18 57-18s28 18 57 18";
  return (
    <>
      <rect x="43" y="17" width="130" height="70" rx="7" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
      <path d={animate ? straight : warped} fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2">
        {animate ? <animate attributeName="d" dur="2.8s" values={`${straight};${warped};${warped};${straight}`} keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
      </path>
      <circle cx="108" cy="52" r="18" fill="none" stroke={COLOR.accent} strokeDasharray="4 4" strokeWidth="2" />
      <path d="m107 38 14 14-14 14M94 52h27" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
    </>
  );
}

export function LassoFillPreview({ animate }: { animate: boolean }): ReactElement {
  const path = "M57 67c-12-17 7-39 31-34 14-17 49-5 47 15 21 8 12 30-9 33-25 4-53 0-69-14Z";
  return (
    <>
      <path d={path} fill={COLOR.accent} fillOpacity={animate ? ".08" : ".72"} stroke={COLOR.fg} strokeDasharray="5 4" strokeWidth="2">
        {animate ? (
          <>
            <animate attributeName="fill-opacity" dur="2.9s" values=".05;.05;.72;.72" keyTimes="0;.56;.72;1" repeatCount="indefinite" />
            <animate attributeName="stroke-dashoffset" dur=".8s" values="0;-18" repeatCount="indefinite" />
          </>
        ) : null}
      </path>
      <g transform={animate ? undefined : "translate(57 67)"}>
        <path d="m0 0 8 19 4-8 7 7 4-4-7-7 8-4Z" fill={COLOR.fg} stroke={COLOR.canvas} strokeLinejoin="round" strokeWidth="2" />
        {animate ? <animateMotion dur="2.9s" path={path} keyPoints="0;1;1" keyTimes="0;.56;1" repeatCount="indefinite" /> : null}
      </g>
      <path d="M158 28v20m-10-10h20" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2.5" />
    </>
  );
}

export function LineArtPreview({ animate, variant }: { animate: boolean; variant: string }): ReactElement {
  const disable = previewVariantMatches(variant, "disable");
  return (
    <g data-preview-operation={disable ? "line-art-disable" : "line-art-enable"}>
      <g opacity={animate ? (disable ? ".18" : "1") : disable ? "1" : ".18"}>
        <path d="m108 20 48 25-48 25-48-25Z" fill={COLOR.accent} stroke={COLOR.accent} strokeLinejoin="round" strokeWidth="2" />
        <path d="m60 45 48 25 48-25v34l-48 25-48-25Z" fill={COLOR.cool} fillOpacity=".72" stroke={COLOR.fg2} strokeLinejoin="round" strokeWidth="2" />
        {animate ? <animate attributeName="opacity" dur="2.8s" values={disable ? ".18;1;1;.18" : "1;.18;.18;1"} keyTimes="0;.42;.76;1" repeatCount="indefinite" /> : null}
      </g>
      <g opacity={animate ? (disable ? "1" : ".15") : disable ? ".15" : "1"}>
        <path d="m108 20 48 25-48 25-48-25Z" fill={COLOR.card} stroke={COLOR.fg} strokeLinejoin="round" strokeWidth="2" />
        <path d="m60 45 48 25 48-25v34l-48 25-48-25Z" fill={COLOR.canvas} stroke={COLOR.fg} strokeLinejoin="round" strokeWidth="2" />
        <path d="M108 70V35M60 45l48-10 48 10M60 79l48-9 48 9" fill="none" stroke={COLOR.fg} strokeDasharray={animate ? "160" : undefined} strokeDashoffset={animate ? "160" : undefined} strokeWidth="1.7">
          {animate ? <animate attributeName="stroke-dashoffset" dur="2.8s" values={disable ? "0;0;160;0" : "160;0;0;160"} keyTimes="0;.42;.76;1" repeatCount="indefinite" /> : null}
        </path>
        {animate ? <animate attributeName="opacity" dur="2.8s" values={disable ? "1;.15;.15;1" : ".15;1;1;.15"} keyTimes="0;.42;.76;1" repeatCount="indefinite" /> : null}
      </g>
      <rect x="143" y="15" width="42" height="17" rx="7" fill={COLOR.raised} stroke={disable ? COLOR.cool : COLOR.accent} strokeWidth="1.2" />
      <text x="164" y="26.5" fill={disable ? COLOR.cool : COLOR.accent} fontSize="7.5" fontWeight="800" textAnchor="middle">{disable ? "COLOR" : "LINE"}</text>
    </g>
  );
}
