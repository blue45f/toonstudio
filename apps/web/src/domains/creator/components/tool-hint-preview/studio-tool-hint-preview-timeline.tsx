import { COLOR, previewVariantMatches } from "./studio-tool-hint-preview-shared";

import type { ReactElement } from "react";

/**
 * Animation timeline, keyframe, frame sequence, onion-skin, timelapse, motion
 * FX, video export, and audio previews.
 *
 * Moved verbatim out of `StudioToolHintPreview.tsx`; every preview stays a pure
 * component whose props are its only inputs.
 */
export function TimelinePreview({ animate, variant }: { animate: boolean; variant: string }): ReactElement {
  const pause = previewVariantMatches(variant, "pause");
  const playheadX = animate ? 64 : pause ? 112 : 142;

  return (
    <>
      <rect x="27" y="20" width="162" height="62" rx="6" fill={COLOR.canvas} stroke={COLOR.lineStrong} strokeWidth="1.4" />
      <path d="M27 37h162M27 54h162M27 71h162M66 20v62" stroke={COLOR.line} strokeWidth="1" />
      <g fill={COLOR.fg3} opacity=".72">
        <rect x="35" y="27" width="21" height="3" rx="1.5" />
        <rect x="35" y="44" width="16" height="3" rx="1.5" />
        <rect x="35" y="61" width="24" height="3" rx="1.5" />
      </g>
      {[
        [86, 28],
        [119, 45],
        [101, 62],
        [158, 62],
      ].map(([x, y], index) => (
        <rect
          key={`${x}-${y}`}
          x={x - 4}
          y={y - 4}
          width="8"
          height="8"
          rx="1.2"
          transform={`rotate(45 ${x} ${y})`}
          fill={index === 3 ? COLOR.accent : COLOR.raised}
          stroke={index === 3 ? COLOR.accent : COLOR.fg2}
          strokeWidth="1.3"
        />
      ))}
      <g transform={`translate(${playheadX} 0)`} data-preview-motion={animate ? "timeline" : undefined}>
        <path d="m0 16-5-6h10Z" fill={COLOR.accent} />
        <path d="M0 16v70" stroke={COLOR.accent} strokeWidth="2" />
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="translate"
            dur="3s"
            values={pause ? "64 0;112 0;112 0;64 0" : "64 0;142 0;142 0;64 0"}
            keyTimes={pause ? "0;.3;.82;1" : "0;.58;.76;1"}
            repeatCount="indefinite"
          />
        ) : null}
      </g>
      {pause ? (
        <path d="M92 85v12M101 85v12" stroke={COLOR.fg} strokeLinecap="round" strokeWidth="3" />
      ) : (
        <path d="m91 91 10-6v12Z" fill={COLOR.fg} opacity=".9" />
      )}
      <rect x="108" y="87" width="54" height="7" rx="3.5" fill={COLOR.raised} />
      <rect x="108" y="87" width={animate ? "18" : pause ? "32" : "42"} height="7" rx="3.5" fill={COLOR.accent}>
        {animate ? <animate attributeName="width" dur="3s" values={pause ? "0;32;32;0" : "0;54;54;0"} keyTimes={pause ? "0;.3;.82;1" : "0;.58;.76;1"} repeatCount="indefinite" /> : null}
      </rect>
    </>
  );
}

export function KeyframePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <rect x="34" y="28" width="148" height="48" rx="7" fill={COLOR.canvas} stroke={COLOR.lineStrong} strokeWidth="1.4" />
      <path d="M34 52h148M73 28v48M111 28v48M149 28v48" stroke={COLOR.line} />
      <g transform={animate ? undefined : "translate(73 52)"} data-preview-motion={animate ? "keyframe" : undefined}>
        <rect x="-8" y="-8" width="16" height="16" rx="2" transform="rotate(45)" fill={COLOR.accent} stroke={COLOR.fg} strokeWidth="1.5" />
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="translate"
            dur="2.8s"
            values="73 52;149 52;149 52;73 52"
            keyTimes="0;.42;.72;1"
            repeatCount="indefinite"
          />
        ) : null}
      </g>
      <circle cx="111" cy="52" r="12" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeDasharray="3 3" opacity={animate ? ".4" : ".9"}>
        {animate ? <animate attributeName="opacity" dur="1.4s" values=".3;.9;.3" repeatCount="indefinite" /> : null}
      </circle>
      <path d="M111 46v12M105 52h12" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2" />
      <path d="m168 84 6 16 4-6 7 5 3-4-7-5 7-4Z" fill={COLOR.fg} stroke={COLOR.canvas} strokeLinejoin="round" strokeWidth="1.6" />
    </>
  );
}

export function FrameSequencePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      {[0, 1, 2].map((index) => {
        const x = 35 + index * 54;
        return (
          <g key={index} transform={`translate(${x} 24)`}>
            <rect width="44" height="49" rx="5" fill={COLOR.canvas} stroke={COLOR.lineStrong} strokeWidth="1.4" />
            <circle cx={13 + index * 3} cy={15 + index * 2} r="6" fill={index === 2 ? COLOR.accent : COLOR.fg3} opacity={index === 2 ? ".85" : ".55"} />
            <path d={`M7 41 18 ${30 - index * 2}l8 6 10-9`} fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
            <text x="22" y="62" fill={COLOR.fg3} fontSize="8" textAnchor="middle">{index + 1}</text>
          </g>
        );
      })}
      <rect x={animate ? "33" : "141"} y="22" width="48" height="53" rx="7" fill="none" stroke={COLOR.accent} strokeWidth="2.2">
        {animate ? <animate attributeName="x" dur="3s" values="33;87;141;141;33" keyTimes="0;.25;.5;.76;1" repeatCount="indefinite" /> : null}
      </rect>
      <path d="m90 88 10-6v12Z" fill={COLOR.fg} />
      <path d="M109 88h69" stroke={COLOR.lineStrong} strokeLinecap="round" strokeWidth="6" />
      <path d="M109 88h23" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="6">
        {animate ? <animate attributeName="d" dur="3s" values="M109 88h0;M109 88h69;M109 88h69;M109 88h0" keyTimes="0;.5;.76;1" repeatCount="indefinite" /> : null}
      </path>
    </>
  );
}

export function OnionSkinPreview({
  animate,
  variant,
}: {
  animate: boolean;
  variant: string;
}): ReactElement {
  const previousCount = previewVariantMatches(variant, "onion-prev-count");
  const nextCount = previewVariantMatches(variant, "onion-next-count");
  const opacity = previewVariantMatches(variant, "onion-opacity");
  const tint = previewVariantMatches(variant, "onion-tint");
  const figures = [
    {
      x: 79,
      color: "var(--color-danger, oklch(0.68 0.2 25))",
      opacity: previousCount ? ".76" : ".42",
      angle: -14,
    },
    { x: 108, color: COLOR.fg, opacity: ".95", angle: 0 },
    {
      x: 137,
      color: tint ? COLOR.accent : COLOR.cool,
      opacity: nextCount || tint ? ".76" : ".42",
      angle: 14,
    },
  ];

  return (
    <>
      {figures.map((figure, index) => (
        <g key={figure.x} transform={`translate(${figure.x} 20) rotate(${figure.angle} 0 36)`} fill="none" stroke={figure.color} strokeLinecap="round" strokeWidth="3" opacity={figure.opacity}>
          <circle cy="9" r="7" fill={COLOR.raised} strokeWidth="1.6" />
          <path d="M0 17v30M0 27l-15 14M0 27l16 11M0 47l-13 27M0 47l15 26" />
          {animate && index !== 1 ? (
            <animate attributeName="opacity" dur="2.4s" values={`${figure.opacity};.75;${figure.opacity}`} repeatCount="indefinite" />
          ) : null}
        </g>
      ))}
      {previousCount || nextCount ? (
        <g data-preview-operation={previousCount ? "previous-count" : "next-count"}>
          <circle cx={previousCount ? "64" : "152"} cy="84" r="12" fill={COLOR.canvas} stroke={COLOR.accent} strokeWidth="2" />
          <path
            d={previousCount ? "M69 77 61 84l8 7" : "m147 77 8 7-8 7"}
            fill="none"
            stroke={COLOR.accent}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.4"
          />
          <text x={previousCount ? "82" : "134"} y="88" fill={COLOR.fg} fontSize="12" fontWeight="700" textAnchor="middle">
            {animate ? "3" : "2"}
            {animate ? <animate attributeName="opacity" dur="1.5s" values=".35;1;.35" repeatCount="indefinite" /> : null}
          </text>
        </g>
      ) : opacity ? (
        <g data-preview-operation="opacity">
          <line x1="54" y1="89" x2="162" y2="89" stroke={COLOR.lineStrong} strokeLinecap="round" strokeWidth="7" />
          <line x1="54" y1="89" x2={animate ? "82" : "139"} y2="89" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="7">
            {animate ? <animate attributeName="x2" dur="2.4s" values="82;139;139;82" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
          </line>
          <circle cx={animate ? "82" : "139"} cy="89" r="7" fill={COLOR.fg} stroke={COLOR.canvas} strokeWidth="2">
            {animate ? <animate attributeName="cx" dur="2.4s" values="82;139;139;82" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
          </circle>
        </g>
      ) : tint ? (
        <g data-preview-operation="tint">
          {[COLOR.accent, COLOR.cool, "var(--color-danger, oklch(0.68 0.2 25))"].map((fill, index) => (
            <circle key={fill} cx={88 + index * 20} cy="88" r={index === 1 ? "7" : "5"} fill={fill} opacity={index === 1 ? "1" : ".55"}>
              {animate && index === 1 ? <animate attributeName="r" dur="1.4s" values="5;8;5" repeatCount="indefinite" /> : null}
            </circle>
          ))}
        </g>
      ) : (
        <>
          <path d="M49 89h118" stroke={COLOR.lineStrong} strokeDasharray="4 4" />
          <g transform={animate ? undefined : "translate(108 88)"} data-preview-operation="toggle">
            <circle r="5" fill={COLOR.accent} />
            {animate ? <animateMotion dur="2.4s" path="M79 88h58H79" repeatCount="indefinite" /> : null}
          </g>
        </>
      )}
    </>
  );
}

export function TimelapsePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      {[0, 1, 2].map((index) => (
        <g key={index} transform={`translate(${31 + index * 10} ${18 + index * 8})`} opacity={index === 2 ? "1" : ".5"}>
          <rect width="82" height="57" rx="5" fill={COLOR.canvas} stroke={index === 2 ? COLOR.accent : COLOR.lineStrong} strokeWidth="1.4" />
          <path d={`M13 43c17-${10 + index * 3} 28 ${8 + index * 2} 48-${13 + index * 2} 8-7 14-6 21-2`} fill="none" stroke={index === 2 ? COLOR.accent : COLOR.fg3} strokeLinecap="round" strokeWidth="2.4" />
        </g>
      ))}
      <path d="M128 48h19l-6-6m6 6-6 6" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
      <rect x="153" y="25" width="42" height="55" rx="6" fill={COLOR.raised} stroke={COLOR.fg2} strokeWidth="1.4" />
      <path d="m168 42 15 9-15 9Z" fill={COLOR.accent} />
      <path d="M159 70h30" stroke={COLOR.lineStrong} strokeLinecap="round" strokeWidth="4" />
      <path d="M159 70h9" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="4">
        {animate ? <animate attributeName="d" dur="2.8s" values="M159 70h0;M159 70h30;M159 70h30;M159 70h0" keyTimes="0;.55;.78;1" repeatCount="indefinite" /> : null}
      </path>
      <circle cx="72" cy="14" r="8" fill={COLOR.raised} stroke={COLOR.cool} strokeWidth="1.5" />
      <path d="M72 14v-5M72 14l4 3" stroke={COLOR.cool} strokeLinecap="round" strokeWidth="1.5" />
    </>
  );
}

export function MotionFxPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <rect x="52" y="13" width="112" height="79" rx="7" fill={COLOR.canvas} stroke={COLOR.lineStrong} strokeWidth="1.4" />
      {[0, 1, 2].map((index) => (
        <g key={index} transform={animate ? undefined : `translate(0 ${index * 23})`}>
          <rect x="63" y="22" width="90" height="18" rx="4" fill={index === 1 ? COLOR.accentSoft : COLOR.raised} stroke={index === 1 ? COLOR.accent : COLOR.line} />
          <path d="M71 34 82 25l8 6 9-5 11 8" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="1.6" />
          {animate ? (
            <animateTransform attributeName="transform" type="translate" dur="3s" values={`0 ${index * 23 + 12};0 ${index * 23};0 ${index * 23};0 ${index * 23 + 12}`} keyTimes="0;.28;.75;1" repeatCount="indefinite" />
          ) : null}
        </g>
      ))}
      <circle cx="140" cy="55" r="13" fill="none" stroke={COLOR.accent} strokeWidth="2" opacity={animate ? ".2" : ".85"}>
        {animate ? <animate attributeName="r" dur="1.5s" values="5;16;5" repeatCount="indefinite" /> : null}
        {animate ? <animate attributeName="opacity" dur="1.5s" values=".9;.1;.9" repeatCount="indefinite" /> : null}
      </circle>
      <path d="m33 64 7-7 7 7M40 57v20" fill="none" stroke={COLOR.cool} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
    </>
  );
}

export function VideoExportPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      {[0, 1, 2].map((index) => (
        <rect key={index} x={25 + index * 27} y={27 + index * 6} width="43" height="34" rx="4" fill={COLOR.canvas} stroke={index === 2 ? COLOR.accent : COLOR.lineStrong} strokeWidth="1.3" opacity={index === 2 ? "1" : ".58"} />
      ))}
      <path d="M106 51h24l-7-7m7 7-7 7" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
      <path d="M140 19h37l14 14v51h-51Z" fill={COLOR.raised} stroke={COLOR.fg2} strokeLinejoin="round" strokeWidth="1.5" />
      <path d="M177 19v15h14" fill={COLOR.canvas} stroke={COLOR.fg2} strokeLinejoin="round" strokeWidth="1.5" />
      <path d="m154 43 18 11-18 11Z" fill={COLOR.accent} />
      <rect x="148" y="73" width="35" height="5" rx="2.5" fill={COLOR.lineStrong} />
      <rect x="148" y="73" width={animate ? "8" : "30"} height="5" rx="2.5" fill={COLOR.accent}>
        {animate ? <animate attributeName="width" dur="2.8s" values="0;35;35;0" keyTimes="0;.58;.8;1" repeatCount="indefinite" /> : null}
      </rect>
      <g transform={animate ? undefined : "translate(116 51)"}>
        <circle r="3.5" fill={COLOR.accent} />
        {animate ? <animateMotion dur="2.8s" path="M88 51H140" keyPoints="0;1;1;0" keyTimes="0;.58;.8;1" repeatCount="indefinite" /> : null}
      </g>
    </>
  );
}

export function AudioPreview({ animate }: { animate: boolean }): ReactElement {
  const bars = [16, 30, 44, 24, 52, 34, 20, 40, 28];

  return (
    <>
      <path d="M35 58h18l21-18v40L53 62H35Z" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeLinejoin="round" strokeWidth="1.8" />
      <path d="M84 48c9 7 9 18 0 25M92 40c17 13 17 32 0 43" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2" opacity={animate ? ".35" : ".8"}>
        {animate ? <animate attributeName="opacity" dur="1.4s" values=".25;1;.25" repeatCount="indefinite" /> : null}
      </path>
      <g transform="translate(111 23)">
        {bars.map((height, index) => (
          <rect key={index} x={index * 9} y={(56 - height) / 2} width="5" height={height} rx="2.5" fill={index % 3 === 1 ? COLOR.accent : COLOR.cool} opacity=".78">
            {animate ? <animate attributeName="height" dur={`${1 + index * 0.08}s`} values={`${height};${Math.max(10, 58 - height)};${height}`} repeatCount="indefinite" /> : null}
            {animate ? <animate attributeName="y" dur={`${1 + index * 0.08}s`} values={`${(56 - height) / 2};${(56 - Math.max(10, 58 - height)) / 2};${(56 - height) / 2}`} repeatCount="indefinite" /> : null}
          </rect>
        ))}
      </g>
      <path d="M112 88h76" stroke={COLOR.lineStrong} strokeLinecap="round" strokeWidth="5" />
      <circle cx={animate ? "126" : "169"} cy="88" r="6" fill={COLOR.accent}>
        {animate ? <animate attributeName="cx" dur="2.4s" values="118;181;181;118" keyTimes="0;.55;.78;1" repeatCount="indefinite" /> : null}
      </circle>
    </>
  );
}

export function FrameActionPreview({
  animate,
  action,
  variant,
}: {
  animate: boolean;
  action: "capture" | "playback" | "reorder" | "duplicate" | "delete";
  variant: string;
}): ReactElement {
  const reorderPrevious = previewVariantMatches(variant, "reorder-previous");
  const reorderNext = previewVariantMatches(variant, "reorder-next");
  const pausePlayback = action === "playback" && previewVariantMatches(variant, "pause");
  const cards = [52, 92, 132];
  return (
    <>
      {cards.map((x, index) => (
        <g key={x} opacity={action === "delete" && index === 1 && animate ? ".2" : "1"}>
          <rect x={x} y="27" width="32" height="43" rx="5" fill={index === 1 ? COLOR.accentSoft : COLOR.canvas} stroke={index === 1 ? COLOR.accent : COLOR.lineStrong} strokeWidth="1.7">
            {action === "delete" && index === 1 && animate ? <animate attributeName="opacity" dur="2.5s" values="1;.12;.12;1" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
          </rect>
          <circle cx={x + 10} cy="39" r="4" fill={index === 1 ? COLOR.accent : COLOR.fg3} />
          <path d={`M${x + 5} 62l8-9 6 6 7-8`} fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2" />
          {action === "reorder" && index === 1 && animate && (reorderPrevious || reorderNext) ? <animateTransform attributeName="transform" type="translate" dur="2.7s" values={`0 0;${reorderPrevious ? -40 : 40} 0;${reorderPrevious ? -40 : 40} 0;0 0`} keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
        </g>
      ))}
      {action === "capture" ? <><rect x="75" y="74" width="66" height="18" rx="6" fill={COLOR.raised} stroke={COLOR.fg2} /><circle cx="108" cy="83" r="6" fill={COLOR.accent}>{animate ? <animate attributeName="r" dur="1.5s" values="4;7;4" repeatCount="indefinite" /> : null}</circle></> : null}
      {action === "playback" ? <>{pausePlayback ? <path d="M94 76v20M108 76v20" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="4" /> : <path d="m93 76 17 10-17 10Z" fill={COLOR.accent} />}<path d="M55 88h104" stroke={COLOR.fg3} strokeLinecap="round" strokeWidth="2" /><circle cx={animate ? "58" : pausePlayback ? "118" : "145"} cy="88" r="5" fill={COLOR.accent}>{animate ? <animate attributeName="cx" dur="2.6s" values={pausePlayback ? "58;118;118;58" : "58;158;158;58"} keyTimes={pausePlayback ? "0;.3;.82;1" : "0;.68;.78;1"} repeatCount="indefinite" /> : null}</circle></> : null}
      {action === "reorder" ? <path data-preview-operation={reorderPrevious ? "previous" : reorderNext ? "next" : "reorder"} d={reorderPrevious ? "M113 18H63m0 0 9-7m-9 7 9 7" : reorderNext ? "M103 18h50m0 0-9-7m9 7-9 7" : "M73 18h70m0 0-8-6m8 6-8 6M143 80H73m0 0 8-6m-8 6 8 6"} fill="none" stroke={COLOR.accent} strokeDasharray={animate ? "9 5" : undefined} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2">{animate ? <animate attributeName="stroke-dashoffset" dur="1.1s" values="0;-28" repeatCount="indefinite" /> : null}</path> : null}
      {action === "duplicate" ? <g transform={animate ? undefined : "translate(0 0)"}><rect x="88" y="22" width="32" height="43" rx="5" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2" />{animate ? <animateTransform attributeName="transform" type="translate" dur="2.6s" values="0 0;40 6;40 6;0 0" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}</g> : null}
      {action === "delete" ? <path d="M94 78h28m-23 0 2 15h14l2-15m-14-5h10" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">{animate ? <animate attributeName="opacity" dur="1.4s" values=".35;1;.35" repeatCount="indefinite" /> : null}</path> : null}
    </>
  );
}
