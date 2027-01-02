import { COLOR, previewVariantMatches } from "./studio-tool-hint-preview-shared";

import type { ReactElement } from "react";

/**
 * Viewport navigation, transform, crop, perspective, history, layer, and
 * dismiss previews.
 *
 * Moved verbatim out of `StudioToolHintPreview.tsx`; every preview stays a pure
 * component whose props are its only inputs.
 */
export function ZoomViewPreview({
  animate,
  variant,
  clipId,
}: {
  animate: boolean;
  variant: string;
  clipId: string;
}): ReactElement {
  const zoomOut = previewVariantMatches(variant, "zoom-out");
  const zoomIn = previewVariantMatches(variant, "zoom-in");
  const actualSize = previewVariantMatches(variant, "actual-size");
  // `zoom-fit` is the persisted/rail action identity. Treat it as the exact
  // fit-width operation when a hint has no authored previewVariant.
  const fitWidth = previewVariantMatches(variant, "fit-width", "zoom-fit");
  const reset = previewVariantMatches(variant, "reset");

  if (actualSize) {
    return (
      <g data-preview-operation="actual-size">
        <rect x="31" y="13" width="154" height="78" rx="7" fill={COLOR.card} stroke={COLOR.lineStrong} strokeWidth="1.5" />
        <rect x="59" y="24" width="98" height="56" rx="4" fill={COLOR.canvas} stroke={COLOR.fg2} strokeWidth="2" />
        <path d="M59 38h98M59 52h98M59 66h98M73 24v56M87 24v56M101 24v56M115 24v56M129 24v56M143 24v56" stroke={COLOR.line} strokeWidth="1" opacity={animate ? ".15" : ".72"}>
          {animate ? <animate attributeName="opacity" dur="2.8s" values=".15;.15;.72;.72;.15" keyTimes="0;.28;.48;.78;1" repeatCount="indefinite" /> : null}
        </path>
        <path d="m70 69 21-22 17 15 13-11 25 18" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.5" />
        <circle cx="80" cy="38" r="5" fill={COLOR.cool} />
        <rect x="132" y="67" width="52" height="24" rx="8" fill={COLOR.raised} stroke={COLOR.fg} strokeWidth="1.8" />
        <text x="158" y="83" fill={COLOR.accent} fontSize="11" fontWeight="800" textAnchor="middle">1:1</text>
        {animate ? (
          <path d="M42 28h10m-10 0 6-6m-6 6 6 6M174 76h-10m10 0-6-6m6 6-6 6" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <animate attributeName="opacity" dur="2.8s" values=".18;.9;.9;.18" keyTimes="0;.4;.72;1" repeatCount="indefinite" />
          </path>
        ) : null}
      </g>
    );
  }

  if (fitWidth) {
    return (
      <g data-preview-operation="fit-width">
        <defs>
          <clipPath id={clipId}>
            <rect x="31" y="14" width="154" height="76" rx="7" />
          </clipPath>
        </defs>
        <rect x="31" y="14" width="154" height="76" rx="7" fill={COLOR.card} stroke={COLOR.lineStrong} strokeWidth="1.5" />
        <g clipPath={`url(#${clipId})`}>
          <g transform={animate ? undefined : "translate(43 -32.5)"}>
            {animate ? <animateTransform attributeName="transform" type="translate" dur="2.8s" values="83 19.5;43 -32.5;43 -32.5;83 19.5" keyTimes="0;.4;.74;1" repeatCount="indefinite" /> : null}
            <g transform={animate ? undefined : "scale(2.6)"}>
              {animate ? <animateTransform attributeName="transform" type="scale" dur="2.8s" values="1;2.6;2.6;1" keyTimes="0;.4;.74;1" repeatCount="indefinite" /> : null}
              <rect width="50" height="65" rx="3" fill={COLOR.canvas} stroke={COLOR.accent} strokeWidth="1.5" />
              <circle cx="13" cy="14" r="5" fill={COLOR.cool} />
              <path d="M5 54 17 35l10 10 7-8 11 17" fill="none" stroke={COLOR.cool} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
            </g>
          </g>
        </g>
        <path d="M43 20v64M173 20v64" stroke={COLOR.fg2} strokeDasharray="3 3" strokeWidth="1.5" />
        <path d="M43 94h130m-130 0 8-6m-8 6 8 6m122-6-8-6m8 6-8 6" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
      </g>
    );
  }

  if (reset) {
    return (
      <g data-preview-operation="reset-view">
        <path d="M108 13v78" stroke={COLOR.cool} strokeDasharray="3 4" strokeWidth="1.2" opacity=".55" />
        <g transform={animate ? undefined : "rotate(0 108 52)"}>
          <rect x="55" y="24" width="106" height="58" rx="5" fill={COLOR.canvas} stroke={COLOR.fg2} strokeWidth="2" />
          <circle cx="79" cy="42" r="6" fill={COLOR.accent} />
          <path d="m62 73 24-22 17 14 14-11 36 19" fill="none" stroke={COLOR.cool} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
          {animate ? (
            <animateTransform attributeName="transform" type="rotate" dur="3s" values="-18 108 52;0 108 52;0 108 52;-18 108 52" keyTimes="0;.42;.74;1" repeatCount="indefinite" />
          ) : null}
        </g>
        <circle cx="166" cy="72" r="18" fill={COLOR.card} stroke={COLOR.fg} strokeWidth="2" />
        <path d="M156 70a11 11 0 1 1 3 9m-3-9-1-8m1 8 8-2" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.3" />
        <path d="M40 30v-12h12M164 18h12v12M176 74v12h-12M52 86H40V74" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2" opacity=".78" />
      </g>
    );
  }

  const zoomScaleValues = zoomOut ? "1;.75;.75;1" : ".75;1;1;.75";
  const staticScale = zoomOut ? .75 : 1;
  return (
    <g data-preview-operation={zoomOut ? "zoom-out" : zoomIn ? "zoom-in" : "zoom-view"}>
      <g transform="translate(104 52)">
        <g transform={animate ? undefined : `scale(${staticScale})`}>
          {animate ? <animateTransform attributeName="transform" type="scale" dur="2.8s" values={zoomScaleValues} keyTimes="0;.38;.72;1" repeatCount="indefinite" /> : null}
          <rect x="-56" y="-34" width="112" height="68" rx="5" fill={COLOR.canvas} stroke={COLOR.fg2} strokeWidth="2" />
          <path d="M-32 15-13-6 3 8 17-3 39 16" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
          <circle cx="-23" cy="-10" r="6" fill={COLOR.cool} />
        </g>
      </g>
      <circle cx="158" cy="71" r="17" fill={COLOR.card} stroke={COLOR.fg} strokeWidth="2" />
      <path d={zoomOut ? "M170 83l13 9M151 71h14" : "M170 83l13 9M151 71h14M158 64v14"} stroke={COLOR.fg} strokeLinecap="round" strokeWidth="2.5" />
      <path d="M42 31V17h14M160 17h14v14M174 73v14h-14M56 87H42V73" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2" opacity=".75" />
    </g>
  );
}

export function ViewHudPreview({ animate, variant }: { animate: boolean; variant: string }): ReactElement {
  const rotate = previewVariantMatches(variant, "rotate-open", "rotate-close");
  const close = previewVariantMatches(variant, "zoom-close", "rotate-close");
  const operation = `${rotate ? "rotate" : "zoom"}-${close ? "close" : "open"}`;
  const collapsedTransform = "translate(0 27) scale(1 .18)";
  return (
    <g data-preview-operation={`view-hud-${operation}`}>
      <rect x="93" y="81" width="30" height="14" rx="7" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="1.5" />
      {rotate ? (
        <path d="M102 88a7 7 0 0 1 12-4m0 0-1-5m1 5-5-1" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
      ) : (
        <><circle cx="107" cy="87" r="4" fill="none" stroke={COLOR.accent} strokeWidth="1.5" /><path d="m110 90 5 4M104 87h6M107 84v6" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="1.4" /></>
      )}
      <path d={close ? "M108 74v-9m0 9-5-5m5 5 5-5" : "M108 65v9m0-9-5 5m5-5 5 5"} fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
      <g transform={!animate ? (close ? collapsedTransform : undefined) : undefined} opacity={!animate && close ? ".28" : "1"}>
        <rect x="42" y="20" width="132" height="39" rx="12" fill={COLOR.card} stroke={COLOR.lineStrong} strokeWidth="1.6" />
        {[58, 88, 128, 158].map((x, index) => (
          <rect key={x} x={x - 11} y="28" width={index === 1 ? "38" : "22"} height="22" rx="7" fill={index === 1 ? COLOR.accentSoft : COLOR.canvas} stroke={index === 1 ? COLOR.accent : COLOR.lineStrong} />
        ))}
        {rotate ? (
          <>
            <path d="M54 40a6 6 0 0 1 10-4m0 0-1-4m1 4-4-1M151 40a6 6 0 0 0 10 4m0 0-1 4m1-4-4 1" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
            <text x="107" y="43.5" fill={COLOR.accent} fontSize="8" fontWeight="800" textAnchor="middle">0°</text>
          </>
        ) : (
          <>
            <path d="M53 39h10M153 39h10m-5-5v10" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="1.7" />
            <text x="107" y="43.5" fill={COLOR.accent} fontSize="8" fontWeight="800" textAnchor="middle">100%</text>
          </>
        )}
        {animate ? (
          <>
            <animateTransform attributeName="transform" type="translate" dur="2.6s" values={close ? "0 0;0 27;0 27;0 0" : "0 27;0 0;0 0;0 27"} keyTimes="0;.4;.76;1" repeatCount="indefinite" />
            <animateTransform attributeName="transform" type="scale" additive="sum" dur="2.6s" values={close ? "1 1;1 .18;1 .18;1 1" : "1 .18;1 1;1 1;1 .18"} keyTimes="0;.4;.76;1" repeatCount="indefinite" />
            <animate attributeName="opacity" dur="2.6s" values={close ? "1;.2;.2;1" : ".2;1;1;.2"} keyTimes="0;.4;.76;1" repeatCount="indefinite" />
          </>
        ) : null}
      </g>
    </g>
  );
}

export function HistoryPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      {[0, 1, 2].map((index) => (
        <g key={index} transform={`translate(${70 + index * 16} ${21 + index * 8})`} opacity={index === 2 ? "1" : ".46"}>
          <rect width="74" height="48" rx="5" fill={index === 2 ? COLOR.canvas : COLOR.raised} stroke={index === 2 ? COLOR.accent : COLOR.lineStrong} strokeWidth="1.5" />
          <circle cx="19" cy="18" r="6" fill={index === 2 ? COLOR.accent : COLOR.fg3} />
          <path d="M11 40 28 25l13 10 10-8 12 13" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
        </g>
      ))}
      <path d="M71 32H48l9-9M48 32l9 9" fill="none" stroke={COLOR.fg} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
      <path d="M48 32c0 19 12 31 31 34" fill="none" stroke={COLOR.accent} strokeDasharray={animate ? "64" : undefined} strokeDashoffset={animate ? "64" : undefined} strokeLinecap="round" strokeWidth="2.5">
        {animate ? <animate attributeName="stroke-dashoffset" dur="2.6s" values="64;0;0;64" keyTimes="0;.38;.72;1" repeatCount="indefinite" /> : null}
      </path>
      <g fill={COLOR.fg3}>
        <circle cx="60" cy="82" r="3" />
        <circle cx="78" cy="82" r="3" />
        <circle cx="96" cy="82" r="3" />
      </g>
      <circle cx={animate ? "96" : "78"} cy="82" r="5" fill={COLOR.accent} stroke={COLOR.canvas} strokeWidth="2">
        {animate ? <animate attributeName="cx" dur="2.6s" values="96;60;60;96" keyTimes="0;.38;.72;1" repeatCount="indefinite" /> : null}
      </circle>
    </>
  );
}

export function LayerPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <g transform="translate(42 4)">
        <path d="m66 18 58 20-58 20L8 38Z" fill={COLOR.raised} stroke={COLOR.lineStrong} strokeLinejoin="round" strokeWidth="1.5" opacity=".65" />
        <path d="m66 32 58 20-58 20L8 52Z" fill={COLOR.canvas} stroke={COLOR.fg2} strokeLinejoin="round" strokeWidth="1.5" opacity=".88" />
        <g transform={animate ? undefined : "translate(0 -10)"}>
          <path d="m66 46 58 20-58 20L8 66Z" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeLinejoin="round" strokeWidth="2" />
          <path d="m43 66 17-9 19 7 12-5 18 7-43 15Z" fill={COLOR.accent} opacity=".72" />
          {animate ? (
            <animateTransform attributeName="transform" type="translate" dur="2.8s" values="0 0;0 -12;0 -12;0 0" keyTimes="0;.32;.72;1" repeatCount="indefinite" />
          ) : null}
        </g>
      </g>
      <g transform="translate(177 32)" fill="none" stroke={COLOR.fg2} strokeWidth="1.8">
        <path d="M-9 0C-4-6 4-6 9 0-4 6 4 6-9 0Z" />
        <circle r="2.5" fill={COLOR.accent} stroke="none" opacity={animate ? ".3" : "1"}>
          {animate ? <animate attributeName="opacity" dur="1.4s" values=".3;1;.3" repeatCount="indefinite" /> : null}
        </circle>
      </g>
    </>
  );
}

export function TransformPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <rect x="48" y="20" width="120" height="66" rx="6" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
      <g transform="translate(108 53)" data-preview-motion={animate ? "transform" : undefined}>
        <g transform={animate ? undefined : "rotate(8) scale(1.08)"}>
          <rect x="-40" y="-21" width="80" height="42" rx="4" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2" />
          <path d="M-31 11-12-7 3 6 15-5 31 11" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
          {animate ? (
            <animateTransform attributeName="transform" type="rotate" dur="3s" values="-5;9;9;-5" keyTimes="0;.42;.72;1" repeatCount="indefinite" />
          ) : null}
        </g>
        {[
          [-40, -21],
          [40, -21],
          [-40, 21],
          [40, 21],
        ].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x - 3} y={y - 3} width="6" height="6" rx="1" fill={COLOR.canvas} stroke={COLOR.fg} />
        ))}
      </g>
      <path d="M177 35a18 18 0 0 1 3 23m0-23-1 10-9-4" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
    </>
  );
}

export function PanPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <rect x="41" y="16" width="134" height="74" rx="8" fill={COLOR.raised} stroke={COLOR.lineStrong} />
      <g transform={animate ? undefined : "translate(9 -4)"} data-preview-motion={animate ? "pan" : undefined}>
        <rect x="59" y="27" width="88" height="52" rx="4" fill={COLOR.canvas} stroke={COLOR.fg2} />
        <circle cx="80" cy="43" r="6" fill={COLOR.accent} />
        <path d="m63 71 24-21 15 14 12-10 29 17" fill="none" stroke={COLOR.cool} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        {animate ? (
          <animateTransform attributeName="transform" type="translate" dur="2.8s" values="-12 7;12 -6;12 -6;-12 7" keyTimes="0;.42;.72;1" repeatCount="indefinite" />
        ) : null}
      </g>
      <path d="M108 12v13m0-13-5 6m5-6 5 6M108 92V79m0 13-5-6m5 6 5-6M34 53h16m-16 0 7-5m-7 5 7 5M182 53h-16m16 0-7-5m7 5-7 5" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
    </>
  );
}

export function MarqueePreview({ animate, ellipse }: { animate: boolean; ellipse: boolean }): ReactElement {
  const common = {
    fill: COLOR.accentSoft,
    stroke: COLOR.fg,
    strokeDasharray: "6 4",
    strokeWidth: "2",
  } as const;
  return (
    <>
      <rect x="43" y="17" width="130" height="70" rx="6" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
      {ellipse ? (
        <ellipse cx="108" cy="52" rx={animate ? "16" : "43"} ry={animate ? "11" : "25"} {...common}>
          {animate ? (
            <>
              <animate attributeName="rx" dur="2.8s" values="16;43;43;16" keyTimes="0;.42;.75;1" repeatCount="indefinite" />
              <animate attributeName="ry" dur="2.8s" values="11;25;25;11" keyTimes="0;.42;.75;1" repeatCount="indefinite" />
              <animate attributeName="stroke-dashoffset" dur=".8s" values="0;-20" repeatCount="indefinite" />
            </>
          ) : null}
        </ellipse>
      ) : (
        <rect x={animate ? "87" : "64"} y={animate ? "42" : "28"} width={animate ? "42" : "88"} height={animate ? "22" : "48"} rx="2" {...common}>
          {animate ? (
            <>
              <animate attributeName="x" dur="2.8s" values="87;64;64;87" keyTimes="0;.42;.75;1" repeatCount="indefinite" />
              <animate attributeName="y" dur="2.8s" values="42;28;28;42" keyTimes="0;.42;.75;1" repeatCount="indefinite" />
              <animate attributeName="width" dur="2.8s" values="42;88;88;42" keyTimes="0;.42;.75;1" repeatCount="indefinite" />
              <animate attributeName="height" dur="2.8s" values="22;48;48;22" keyTimes="0;.42;.75;1" repeatCount="indefinite" />
              <animate attributeName="stroke-dashoffset" dur=".8s" values="0;-20" repeatCount="indefinite" />
            </>
          ) : null}
        </rect>
      )}
      <path d="m161 73 7 17 4-7 7 6 4-4-7-6 7-4Z" fill={COLOR.fg} stroke={COLOR.canvas} strokeLinejoin="round" strokeWidth="2" />
    </>
  );
}

export function CropPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <rect x="51" y="16" width="114" height="74" rx="6" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
      <circle cx="77" cy="38" r="8" fill={COLOR.accent} />
      <path d="m56 80 29-29 18 16 14-13 43 26" fill={COLOR.cool} opacity=".55" />
      <rect x={animate ? "46" : "63"} y={animate ? "12" : "23"} width={animate ? "124" : "91"} height={animate ? "82" : "58"} fill="none" stroke={COLOR.fg} strokeWidth="2.5">
        {animate ? (
          <>
            <animate attributeName="x" dur="2.9s" values="46;63;63;46" keyTimes="0;.42;.74;1" repeatCount="indefinite" />
            <animate attributeName="y" dur="2.9s" values="12;23;23;12" keyTimes="0;.42;.74;1" repeatCount="indefinite" />
            <animate attributeName="width" dur="2.9s" values="124;91;91;124" keyTimes="0;.42;.74;1" repeatCount="indefinite" />
            <animate attributeName="height" dur="2.9s" values="82;58;58;82" keyTimes="0;.42;.74;1" repeatCount="indefinite" />
          </>
        ) : null}
      </rect>
      <path d="M39 31h21V10M177 73h-21v21" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="3" />
    </>
  );
}

export function PerspectivePreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <>
      <path d="M38 43h140" stroke={COLOR.fg3} strokeWidth="1.5" />
      {[-44, -24, 0, 24, 44].map((offset) => (
        <path key={offset} d={`M108 43 ${108 + offset * 1.65} 92`} stroke={COLOR.lineStrong} strokeWidth="1.4" />
      ))}
      <circle cx="108" cy="43" r={animate ? "4" : "6"} fill={COLOR.accent}>
        {animate ? <animate attributeName="r" dur="1.4s" values="4;7;4" repeatCount="indefinite" /> : null}
      </circle>
      <path d="M51 77 108 43l58 34" fill="none" stroke={COLOR.accent} strokeDasharray="122" strokeDashoffset={animate ? "122" : "0"} strokeLinecap="round" strokeWidth="3">
        {animate ? <animate attributeName="stroke-dashoffset" dur="2.8s" values="122;0;0" keyTimes="0;.72;1" repeatCount="indefinite" /> : null}
      </path>
      <path d="M70 77V59h20v7M146 77V59h-20v7" fill="none" stroke={COLOR.fg2} strokeWidth="2" />
    </>
  );
}

export function RotateViewPreview({
  animate,
  variant,
}: {
  animate: boolean;
  variant: string;
}): ReactElement {
  const rotateLeft = previewVariantMatches(variant, "rotate-left");
  const rotateRight = previewVariantMatches(variant, "rotate-right");
  const endRotation = rotateLeft ? -90 : rotateRight ? 90 : 18;
  const rotationValues = rotateLeft
    ? "0;-90;-90;0"
    : rotateRight
      ? "0;90;90;0"
      : "-15;18;18;-15";
  return (
    <g data-preview-operation={rotateLeft ? "rotate-left" : rotateRight ? "rotate-right" : "rotate-view"}>
      <g transform="translate(108 52)">
        <g transform={animate ? undefined : `rotate(${endRotation})`}>
          <rect x="-46" y="-28" width="92" height="56" rx="5" fill={COLOR.canvas} stroke={COLOR.fg2} strokeWidth="2" />
          <circle cx="-24" cy="-10" r="7" fill={COLOR.accent} />
          <path d="m-40 20 24-21L1 14l13-11 25 17" fill="none" stroke={COLOR.cool} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
          {animate ? <animateTransform attributeName="transform" type="rotate" dur="3s" values={rotationValues} keyTimes="0;.45;.72;1" repeatCount="indefinite" /> : null}
        </g>
      </g>
      <path
        d={rotateLeft
          ? "M68 22a62 62 0 0 0-17 69m0 0-2-13m2 13 12-5"
          : rotateRight
            ? "M148 22a62 62 0 0 1 17 69m0 0 2-13m-2 13-12-5"
            : "M51 32a66 66 0 0 1 104-9m0 0-13-1m13 1-4 12M165 72a66 66 0 0 1-104 9m0 0 13 1m-13-1 4-12"}
        fill="none"
        stroke={COLOR.accent}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.2"
      />
    </g>
  );
}

export function FlipViewPreview({
  animate,
  variant,
}: {
  animate: boolean;
  variant: string;
}): ReactElement {
  const restore = previewVariantMatches(variant, "restore");
  const startScale = restore ? "-1 1" : "1 1";
  const endScale = restore ? "1 1" : "-1 1";
  return (
    <g data-preview-operation={restore ? "restore-view" : "flip-view"}>
      <path d="M108 14v76" stroke={COLOR.cool} strokeDasharray="4 4" strokeWidth="1.5" />
      <g transform="translate(108 0)">
        <g transform={animate ? `scale(${startScale})` : `scale(${endScale})`}>
          <g transform="translate(-108 0)">
            <rect x="50" y="23" width="116" height="61" rx="6" fill={COLOR.canvas} stroke={COLOR.fg2} strokeWidth="2" />
            <circle cx="77" cy="43" r="8" fill={COLOR.accent} />
            <path d="m57 76 30-26 18 16 13-12 39 22" fill="none" stroke={COLOR.cool} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
          </g>
          {animate ? (
            <animateTransform
              attributeName="transform"
              type="scale"
              dur="2.8s"
              values={`${startScale};${endScale};${endScale};${startScale}`}
              keyTimes="0;.42;.72;1"
              repeatCount="indefinite"
            />
          ) : null}
        </g>
      </g>
      <path d={restore ? "M48 52h38m0 0-9-8m9 8-9 8M168 52h-38m0 0 9-8m-9 8 9 8" : "M86 52H48m0 0 9-8m-9 8 9 8M130 52h38m0 0-9-8m9 8-9 8"} fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
    </g>
  );
}

export function DismissPreview({ animate }: { animate: boolean }): ReactElement {
  return (
    <g data-preview-operation="dismiss">
      <rect x="31" y="25" width="154" height="54" rx="14" fill={COLOR.card} stroke={COLOR.lineStrong} strokeWidth="1.5" opacity={animate ? "1" : ".28"}>
        {animate ? <animate attributeName="opacity" dur="2.5s" values="1;1;.2;.2;1" keyTimes="0;.38;.58;.82;1" repeatCount="indefinite" /> : null}
      </rect>
      <path d="M52 52h22M85 52h22M118 52h22" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="5" opacity={animate ? ".82" : ".2"}>
        {animate ? <animate attributeName="opacity" dur="2.5s" values=".82;.82;.15;.15;.82" keyTimes="0;.38;.58;.82;1" repeatCount="indefinite" /> : null}
      </path>
      <circle cx="163" cy="52" r="13" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="1.8" />
      <path d="m157 46 12 12m0-12-12 12" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2.4" />
      <path d="M108 88v-17m0 17-7-7m7 7 7-7" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" opacity={animate ? ".25" : ".85"}>
        {animate ? <animate attributeName="opacity" dur="2.5s" values=".25;.25;.9;.9;.25" keyTimes="0;.38;.58;.82;1" repeatCount="indefinite" /> : null}
      </path>
    </g>
  );
}

export function HistoryStepPreview({ animate, direction }: { animate: boolean; direction: "undo" | "redo" }): ReactElement {
  const mirror = direction === "redo";
  return (
    <>
      {[0, 1, 2].map((index) => (
        <rect key={index} x={68 + index * 13} y={23 + index * 8} width="80" height="51" rx="6" fill={index === 2 ? COLOR.canvas : COLOR.raised} stroke={index === 2 ? COLOR.accent : COLOR.lineStrong} opacity={index === 2 ? "1" : ".48"} />
      ))}
      <g transform={mirror ? "translate(216 0) scale(-1 1)" : undefined}>
        <path d="M73 34H43l11-11M43 34l11 11" fill="none" stroke={COLOR.fg} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        <path d="M43 34c0 27 19 43 49 43" fill="none" stroke={COLOR.accent} strokeDasharray="82" strokeDashoffset={animate ? "82" : "0"} strokeLinecap="round" strokeWidth="3">
          {animate ? <animate attributeName="stroke-dashoffset" dur="2.5s" values="82;0;0;82" keyTimes="0;.4;.72;1" repeatCount="indefinite" /> : null}
        </path>
      </g>
      <path d="M99 49h37M99 59h27" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2" />
    </>
  );
}

export function LayerActionPreview({
  animate,
  action,
  variant,
}: {
  animate: boolean;
  action: "visibility" | "lock" | "merge" | "actions";
  variant: string;
}): ReactElement {
  const hidden = previewVariantMatches(variant, "hide", "batch-hide");
  const shown = previewVariantMatches(variant, "show", "batch-show");
  const batchVisibility = previewVariantMatches(variant, "batch-show", "batch-hide");
  const unlocked = previewVariantMatches(variant, "unlock", "batch-unlock");
  const batchLock = previewVariantMatches(variant, "batch-lock", "batch-unlock");
  const flattenVisible = previewVariantMatches(variant, "flatten-visible");
  return (
    <g
      data-preview-operation={
        action === "visibility"
          ? batchVisibility
            ? hidden
              ? "batch-hide"
              : "batch-show"
            : hidden
              ? "hide"
              : shown
                ? "show"
                : "visibility"
          : action === "lock"
            ? batchLock
              ? unlocked
                ? "batch-unlock"
                : "batch-lock"
              : unlocked
                ? "unlock"
                : "lock"
            : action === "merge"
              ? flattenVisible
                ? "flatten-visible"
                : "merge-selected"
              : "actions"
      }
    >
      {[0, 1, 2].map((index) => (
        <path key={index} d={`m108 ${17 + index * 18} 53 18-53 18-53-18Z`} fill={index === 1 ? COLOR.accentSoft : COLOR.canvas} stroke={index === 1 ? COLOR.accent : COLOR.lineStrong} strokeLinejoin="round" strokeWidth="1.7" opacity={action === "merge" && animate ? `${.45 + index * .2}` : "1"}>
          {action === "merge" && animate ? <animateTransform attributeName="transform" type="translate" dur="2.8s" values={`0 0;0 ${18 - index * 18};0 ${18 - index * 18};0 0`} keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
        </path>
      ))}
      {action === "visibility" ? (
        <>
          {(batchVisibility ? [28, 52, 76] : [37]).map((y) => (
            <g key={y}>
              <path d={`M160 ${y}c9-9 22-9 31 0-9 9-22 9-31 0Z`} fill="none" stroke={COLOR.fg2} strokeWidth={batchVisibility ? "1.5" : "2"} />
              <circle cx="176" cy={y} r={batchVisibility ? "3" : "4"} fill={COLOR.accent} opacity={hidden ? ".25" : "1"}>
                {animate ? <animate attributeName="opacity" dur="1.5s" values={hidden ? "1;.12;.12;1" : ".15;1;1;.15"} keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
              </circle>
              {hidden ? <path d={`m158 ${y - 12} 36 25`} stroke={COLOR.accent} strokeLinecap="round" strokeWidth={batchVisibility ? "2" : "2.5"} /> : null}
            </g>
          ))}
          {batchVisibility ? (
            <g>
              <rect x="166" y="87" width="26" height="14" rx="6" fill={COLOR.raised} stroke={COLOR.accent} strokeWidth="1.2" />
              <text x="179" y="97" fill={COLOR.accent} fontSize="8" fontWeight="800" textAnchor="middle">ALL</text>
            </g>
          ) : null}
        </>
      ) : null}
      {action === "lock" ? (
        <>
          {(batchLock ? [28, 52, 76] : [52]).map((y) => (
            <g key={y} transform={`translate(174 ${y})${batchLock ? " scale(.72)" : ""}`}>
              <rect x="-12" y="-2" width="24" height="20" rx="4" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2" />
              <path
                d={unlocked ? "M-7-2v-7a7 7 0 0 1 12-5v7" : "M-7-2v-7a7 7 0 0 1 14 0v7"}
                fill="none"
                stroke={COLOR.fg}
                strokeWidth="2"
              >
                {animate ? (
                  <animate
                    attributeName="d"
                    dur="2.5s"
                    values={unlocked
                      ? "M-7-2v-7a7 7 0 0 1 14 0v7;M-7-2v-7a7 7 0 0 1 12-5v7;M-7-2v-7a7 7 0 0 1 12-5v7;M-7-2v-7a7 7 0 0 1 14 0v7"
                      : "M-7-2v-7a7 7 0 0 1 12-5v7;M-7-2v-7a7 7 0 0 1 14 0v7;M-7-2v-7a7 7 0 0 1 14 0v7;M-7-2v-7a7 7 0 0 1 12-5v7"}
                    keyTimes="0;.42;.72;1"
                    repeatCount="indefinite"
                  />
                ) : null}
              </path>
            </g>
          ))}
          {batchLock ? (
            <g>
              <rect x="161" y="87" width="26" height="14" rx="6" fill={COLOR.raised} stroke={COLOR.accent} strokeWidth="1.2" />
              <text x="174" y="97" fill={COLOR.accent} fontSize="8" fontWeight="800" textAnchor="middle">ALL</text>
            </g>
          ) : null}
        </>
      ) : null}
      {action === "actions" ? <g>{[76, 108, 140].map((x, index) => <circle key={x} cx={x} cy="90" r="5" fill={index === 1 ? COLOR.accent : COLOR.fg2}>{animate && index === 1 ? <animate attributeName="r" dur="1.4s" values="4;7;4" repeatCount="indefinite" /> : null}</circle>)}</g> : null}
      {action === "merge" ? (
        flattenVisible ? (
          <g>
            <rect x="158" y="70" width="31" height="22" rx="4" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2" />
            <path d="M164 78h19M164 84h19" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2" />
            {animate ? <animateTransform attributeName="transform" type="translate" dur="2.8s" values="0 8;0 0;0 0;0 8" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
          </g>
        ) : (
          <path d="M165 83h24m-12-12v24" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2.5">
            {animate ? <animate attributeName="opacity" dur="1.4s" values=".3;1;.3" repeatCount="indefinite" /> : null}
          </path>
        )
      ) : null}
    </g>
  );
}

export function LayerSelectionActionPreview({
  animate,
  action,
}: {
  animate: boolean;
  action: "duplicate" | "front" | "back" | "delete";
}): ReactElement {
  if (action === "delete") {
    return (
      <>
        <g opacity={animate ? "1" : ".18"}>
          <rect x="49" y="20" width="91" height="58" rx="7" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2" />
          <circle cx="72" cy="39" r="7" fill={COLOR.accent} />
          <path d="m57 69 24-22 17 15 12-10 22 17" fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2.5" />
          {animate ? <animate attributeName="opacity" dur="2.6s" values="1;1;.12;.12;1" keyTimes="0;.32;.58;.78;1" repeatCount="indefinite" /> : null}
        </g>
        <g transform="translate(164 62)">
          <path d="M-13-9h26m-22 0 2 23H7L9-9m-11-6h4m-6 0h8" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
          {animate ? <animateTransform attributeName="transform" additive="sum" type="translate" dur="2.6s" values="0 8;0 0;0 0;0 8" keyTimes="0;.32;.78;1" repeatCount="indefinite" /> : null}
        </g>
      </>
    );
  }

  if (action === "duplicate") {
    return (
      <>
        <rect x="51" y="25" width="84" height="55" rx="7" fill={COLOR.canvas} stroke={COLOR.fg2} strokeWidth="2" />
        <g transform={animate ? undefined : "translate(31 -12)"}>
          <rect x="72" y="34" width="84" height="55" rx="7" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2" />
          <path d="M93 62h42M114 41v42" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2.5" />
          {animate ? <animateTransform attributeName="transform" type="translate" dur="2.8s" values="0 0;31 -12;31 -12;0 0" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}
        </g>
      </>
    );
  }

  const toFront = action === "front";
  return (
    <>
      {[0, 1, 2].map((index) => {
        const selected = index === (toFront ? 0 : 2);
        return (
          <g key={index} transform={`translate(${58 + index * 25} ${22 + index * 14})`}>
            <rect width="80" height="46" rx="6" fill={selected ? COLOR.accentSoft : COLOR.canvas} stroke={selected ? COLOR.accent : COLOR.lineStrong} strokeWidth="2" />
            {selected && animate ? (
              <animateTransform
                attributeName="transform"
                additive="sum"
                type="translate"
                dur="2.8s"
                values={`0 0;${toFront ? 50 : -50} ${toFront ? 28 : -28};${toFront ? 50 : -50} ${toFront ? 28 : -28};0 0`}
                keyTimes="0;.42;.72;1"
                repeatCount="indefinite"
              />
            ) : null}
          </g>
        );
      })}
      <path d={toFront ? "M170 74V25m0 0-8 9m8-9 8 9" : "M46 30v49m0 0-8-9m8 9 8-9"} fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
    </>
  );
}
