import { STUDIO_PALETTES } from "../../color/color-palettes";

import { COLOR, previewVariantMatches } from "./studio-tool-hint-preview-shared";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { ReactElement } from "react";

/**
 * Color palette and filter engine previews.
 *
 * Moved verbatim out of `StudioToolHintPreview.tsx`; every preview stays a pure
 * component whose props are its only inputs.
 */
const COLOR_PREVIEW_SWATCHES = [
  "oklch(0.78 0.15 28)",
  "oklch(0.84 0.13 76)",
  "oklch(0.74 0.14 151)",
  "oklch(0.76 0.12 232)",
  "oklch(0.7 0.16 304)",
] as const;

/** Palette selection preview shared by the color trigger, palette tabs, and swatches. */
export function ColorPalettePreview({
  animate,
  variant,
}: {
  animate: boolean;
  variant: string;
}): ReactElement {
  const builtInPalette = STUDIO_PALETTES.find((palette) =>
    previewVariantMatches(variant, `palette-${palette.id}`)
  );
  if (builtInPalette) {
    const swatches = [0, 2, 4, 6, 8, builtInPalette.colors.length - 1]
      .map((index) => builtInPalette.colors[index])
      .filter((color): color is string => color !== undefined);
    return (
      <g data-preview-operation={`palette-${builtInPalette.id}`}>
        <rect x="35" y="13" width="146" height="78" rx="10" fill={COLOR.canvas} stroke={COLOR.lineStrong} strokeWidth="1.5" />
        <text x="46" y="29" fill={COLOR.fg} fontSize="9" fontWeight="800">
          {builtInPalette.label}
        </text>
        <g transform="translate(46 36)">
          <rect width="124" height="30" rx="7" fill={swatches[0]} opacity=".92" />
          <path d="M0 30 29 9l19 13L67 6l30 24Z" fill={swatches[3]} opacity=".9" />
          <circle cx="103" cy="11" r="8" fill={swatches[4]} />
          <path d="M0 30h124" stroke={swatches[5]} strokeWidth="3" />
        </g>
        <g transform="translate(46 73)">
          {swatches.map((color, index) => (
            <g key={`${color}-${index}`} transform={`translate(${index * 21} 0)`}>
              <rect width="17" height="11" rx="3" fill={color} stroke={index === 3 ? COLOR.fg : COLOR.lineStrong} strokeWidth={index === 3 ? "1.8" : "1"} />
              {index === 3 ? (
                <rect width="17" height="11" rx="3" fill="none" stroke={COLOR.accent} opacity={animate ? ".28" : ".9"}>
                  {animate ? <animate attributeName="opacity" dur="1.8s" values=".25;1;.25" repeatCount="indefinite" /> : null}
                </rect>
              ) : null}
            </g>
          ))}
        </g>
      </g>
    );
  }
  const primaryColor = previewVariantMatches(variant, "primary-color");
  const secondaryColor = previewVariantMatches(variant, "secondary-color");
  const swapColors = previewVariantMatches(variant, "swap-colors");
  if (primaryColor || secondaryColor || swapColors) {
    const operation = primaryColor
      ? "primary-color"
      : secondaryColor
        ? "secondary-color"
        : "swap-colors";
    const primaryFill = COLOR_PREVIEW_SWATCHES[0];
    const secondaryFill = COLOR_PREVIEW_SWATCHES[3];
    const shouldSwap = swapColors && animate;

    return (
      <g data-preview-operation={operation}>
        <rect x="47" y="20" width="122" height="65" rx="10" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
        <g>
          <rect
            x="69"
            y="31"
            width="49"
            height="42"
            rx="8"
            fill={primaryFill}
            stroke={primaryColor ? COLOR.fg : COLOR.lineStrong}
            strokeWidth={primaryColor ? "3" : "1.5"}
          />
          {shouldSwap ? (
            <animateTransform
              attributeName="transform"
              type="translate"
              dur="2.8s"
              values="0 0;42 19;42 19;0 0"
              keyTimes="0;.42;.72;1"
              repeatCount="indefinite"
            />
          ) : null}
        </g>
        <g>
          <rect
            x="111"
            y="50"
            width="49"
            height="42"
            rx="8"
            fill={secondaryFill}
            stroke={secondaryColor ? COLOR.fg : COLOR.lineStrong}
            strokeWidth={secondaryColor ? "3" : "1.5"}
          />
          {shouldSwap ? (
            <animateTransform
              attributeName="transform"
              type="translate"
              dur="2.8s"
              values="0 0;-42 -19;-42 -19;0 0"
              keyTimes="0;.42;.72;1"
              repeatCount="indefinite"
            />
          ) : null}
        </g>
        {swapColors ? (
          <g fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5">
            <path d="M61 70c-8-13-5-29 6-39m0 0-1 10m1-10-10 2" />
            <path d="M173 42c8 13 5 29-6 39m0 0 1-10m-1 10 10-2" />
            {animate ? (
              <animate attributeName="stroke-dasharray" dur="1.4s" values="1 7;9 3;1 7" repeatCount="indefinite" />
            ) : null}
          </g>
        ) : (
          <>
            <circle
              cx={primaryColor ? "94" : "136"}
              cy={primaryColor ? "52" : "71"}
              r="29"
              fill="none"
              stroke={COLOR.accent}
              strokeWidth="2"
              opacity={animate ? ".25" : ".78"}
            >
              {animate ? (
                <animate attributeName="r" dur="2s" values="24;31;24" repeatCount="indefinite" />
              ) : null}
            </circle>
            <text
              x={primaryColor ? "94" : "136"}
              y={primaryColor ? "56" : "75"}
              fill={COLOR.fg}
              fontSize="10"
              fontWeight="800"
              textAnchor="middle"
            >
              {primaryColor ? translateBilingualPair("studio.toolHintPicture", "주", "Main") : translateBilingualPair("studio.toolHintPicture", "보조", "2nd")}
            </text>
          </>
        )}
      </g>
    );
  }

  const bubbleFill = previewVariantMatches(variant, "bubble-fill");
  const paletteFamily = previewVariantMatches(variant, "palette-family");
  const recentSwatch = previewVariantMatches(variant, "recent-swatch");
  const paletteSwatch = previewVariantMatches(variant, "palette-swatch");
  const operation = bubbleFill
    ? "bubble-fill"
    : paletteFamily
      ? "palette-family"
      : recentSwatch
        ? "recent-swatch"
        : paletteSwatch
          ? "palette-swatch"
          : "brush-shape";
  const selectedIndex = bubbleFill ? 4 : paletteFamily ? 2 : recentSwatch ? 1 : paletteSwatch ? 3 : 0;
  const selectedColor = COLOR_PREVIEW_SWATCHES[selectedIndex];
  const selectedX = 53 + selectedIndex * 28;

  return (
    <g data-preview-operation={operation}>
      {paletteFamily ? (
        <>
          {[translateBilingualPair("studio.toolHintPicture", "인물", "People"), translateBilingualPair("studio.toolHintPicture", "배경", "Scenery"), translateBilingualPair("studio.toolHintPicture", "무드", "Mood")].map((label, index) => (
            <g key={label} transform={`translate(${45 + index * 48} 22)`}>
              <rect
                width="42"
                height="16"
                rx="5"
                fill={index === 1 ? COLOR.accentSoft : COLOR.canvas}
                stroke={index === 1 ? COLOR.accent : COLOR.lineStrong}
              />
              <text
                x="21"
                y="11"
                fill={index === 1 ? COLOR.accent : COLOR.fg3}
                fontSize="7.5"
                fontWeight="700"
                textAnchor="middle"
              >
                {label}
              </text>
            </g>
          ))}
          <rect x="88" y="18" width="42" height="24" rx="7" fill="none" stroke={COLOR.accent} opacity={animate ? ".28" : ".72"}>
            {animate ? (
              <animate attributeName="opacity" dur="2.4s" values=".2;.8;.2" repeatCount="indefinite" />
            ) : null}
          </rect>
        </>
      ) : bubbleFill ? (
        <path
          d="M58 23h75c14 0 23 9 23 20v10c0 12-9 20-23 20H98L82 86l3-13H58c-14 0-23-8-23-20V43c0-11 9-20 23-20Z"
          fill={selectedColor}
          fillOpacity={animate ? ".18" : ".82"}
          stroke={COLOR.fg2}
          strokeWidth="2"
          strokeLinejoin="round"
        >
          {animate ? (
            <animate attributeName="fill-opacity" dur="2.7s" values=".18;.18;.82;.82" keyTimes="0;.28;.52;1" repeatCount="indefinite" />
          ) : null}
        </path>
      ) : paletteSwatch || recentSwatch ? (
        <>
          <rect x="72" y="17" width="72" height="48" rx="9" fill={COLOR.canvas} stroke={COLOR.lineStrong} />
          <rect
            x="78"
            y="23"
            width="60"
            height="36"
            rx="6"
            fill={selectedColor}
            opacity={animate ? ".32" : "1"}
          >
            {animate ? (
              <animate attributeName="opacity" dur="2.5s" values=".32;1;1;.32" keyTimes="0;.34;.72;1" repeatCount="indefinite" />
            ) : null}
          </rect>
          {paletteSwatch ? (
            <path d="m98 41 7 7 14-16" fill="none" stroke={COLOR.fg} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
          ) : (
            <path d="M91 42h34m-28-8-8 8 8 8" fill="none" stroke={COLOR.fg} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
          )}
        </>
      ) : (
        <>
          <path
            d="M40 39c19-19 34 16 54-3 17-16 30 10 48-8"
            fill="none"
            stroke={selectedColor}
            strokeLinecap="round"
            strokeWidth="7"
            opacity={animate ? ".28" : ".96"}
          >
            {animate ? (
              <animate attributeName="opacity" dur="2.6s" values=".28;.28;.96;.96" keyTimes="0;.3;.5;1" repeatCount="indefinite" />
            ) : null}
          </path>
          <rect
            x="145"
            y="20"
            width="31"
            height="31"
            rx="5"
            fill={selectedColor}
            fillOpacity={animate ? ".16" : ".74"}
            stroke={selectedColor}
            strokeWidth="2"
          >
            {animate ? (
              <animate attributeName="fill-opacity" dur="2.6s" values=".16;.16;.74;.74" keyTimes="0;.3;.5;1" repeatCount="indefinite" />
            ) : null}
          </rect>
        </>
      )}

      <g transform="translate(0 2)">
        {COLOR_PREVIEW_SWATCHES.map((fill, index) => (
          <rect
            key={fill}
            x={43 + index * 28}
            y="72"
            width="20"
            height="16"
            rx="4"
            fill={fill}
            stroke={index === selectedIndex ? COLOR.fg : COLOR.lineStrong}
            strokeWidth={index === selectedIndex ? "2" : "1"}
          />
        ))}
        <rect
          x={selectedX - 12}
          y="68"
          width="24"
          height="24"
          rx="6"
          fill="none"
          stroke={COLOR.accent}
          strokeWidth="1.5"
          opacity={animate ? ".25" : ".76"}
        >
          {animate ? (
            <animate attributeName="opacity" dur="1.5s" values=".25;.86;.25" repeatCount="indefinite" />
          ) : null}
        </rect>
      </g>
      <path
        d="m164 63 6 17 4-6 7 6 3-3-7-6 7-4Z"
        fill={COLOR.fg}
        stroke={COLOR.canvas}
        strokeLinejoin="round"
        strokeWidth="1.7"
      >
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="translate"
            dur="2.6s"
            values={`${selectedX - 164} 9;${selectedX - 164} 9;0 0;0 0;${selectedX - 164} 9`}
            keyTimes="0;.22;.44;.72;1"
            repeatCount="indefinite"
          />
        ) : null}
      </path>
    </g>
  );
}

const FILTER_PREVIEW_ENGINES = [
  "gaussian-blur",
  "motion-blur",
  "blur",
  "curves",
  "levels",
  "brightness-contrast",
  "hue-saturation",
  "color-balance",
  "channel-mixer",
  "gradient-map",
  "sharpen",
  "noise",
  "invert",
] as const;

type FilterPreviewEngine = (typeof FILTER_PREVIEW_ENGINES)[number];

function filterPreviewEngine(variant: string): FilterPreviewEngine | null {
  return FILTER_PREVIEW_ENGINES.find((engine) => previewVariantMatches(variant, engine)) ?? null;
}

function FilterEnginePreview({
  animate,
  engine,
}: {
  animate: boolean;
  engine: FilterPreviewEngine;
}): ReactElement {
  const frame = <rect x="39" y="16" width="138" height="72" rx="7" fill={COLOR.canvas} stroke={COLOR.lineStrong} strokeWidth="1.7" />;

  if (engine === "curves") {
    return <>{frame}<path d="M55 76V29h105M58 72c30 0 32-35 59-35 19 0 19 23 42 23" fill="none" stroke={COLOR.accent} strokeDasharray="148" strokeDashoffset={animate ? "148" : "0"} strokeLinecap="round" strokeWidth="3">{animate ? <animate attributeName="stroke-dashoffset" dur="2.7s" values="148;0;0" keyTimes="0;.72;1" repeatCount="indefinite" /> : null}</path><circle cx="90" cy="51" r="4" fill={COLOR.cool} /><circle cx="132" cy="45" r="4" fill={COLOR.cool} /></>;
  }
  if (engine === "levels") {
    return <>{frame}<path d="M53 70V61h8V45h8v12h8V35h8v29h8V51h8v19h8V29h8v41h8V43h8v27h8V56h8v14h8" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeLinejoin="round" strokeWidth="1.5" /><path d="M56 80h102" stroke={COLOR.fg2} strokeWidth="2" /><path d="m65 80 6-9 6 9m32 0 6-9 6 9m29 0 6-9 6 9" fill={COLOR.accent} opacity={animate ? ".35" : "1"}>{animate ? <animate attributeName="opacity" dur="1.4s" values=".3;1;.3" repeatCount="indefinite" /> : null}</path></>;
  }
  if (engine === "brightness-contrast") {
    return <>{frame}<circle cx="79" cy="52" r="18" fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2" /><circle cx="137" cy="52" r="18" fill={COLOR.raised} stroke={COLOR.fg2} strokeWidth="2" /><path d="M137 34a18 18 0 0 1 0 36Z" fill={COLOR.fg} /><g stroke={COLOR.accent} strokeLinecap="round" strokeWidth="2">{[[79,25,79,18],[79,79,79,86],[52,52,45,52],[106,52,113,52]].map((p,index)=><path key={index} d={`M${p[0]} ${p[1]} ${p[2]} ${p[3]}`} />)}</g><circle cx="79" cy="52" r={animate ? "8" : "12"} fill={COLOR.accent}>{animate ? <animate attributeName="r" dur="2.3s" values="7;13;7" repeatCount="indefinite" /> : null}</circle></>;
  }
  if (engine === "hue-saturation") {
    return <>{frame}<circle cx="108" cy="52" r="29" fill="none" stroke={COLOR.fg3} strokeWidth="8" /><path d="M108 23a29 29 0 0 1 25 15" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="8" /><path d="M133 38a29 29 0 0 1-2 31" fill="none" stroke={COLOR.cool} strokeLinecap="round" strokeWidth="8" /><circle cx="108" cy="52" r={animate ? "7" : "17"} fill={COLOR.accentSoft} stroke={COLOR.accent}>{animate ? <animate attributeName="r" dur="2.5s" values="7;18;18;7" keyTimes="0;.4;.72;1" repeatCount="indefinite" /> : null}</circle></>;
  }
  if (engine === "color-balance") {
    return <>{frame}<path d="M57 64h102M108 36v39" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="2" /><g transform={animate ? undefined : "rotate(-8 108 64)"}><path d="M65 64h86" stroke={COLOR.accent} strokeLinecap="round" strokeWidth="3" /><circle cx="70" cy="50" r="10" fill={COLOR.cool} /><circle cx="146" cy="50" r="10" fill={COLOR.accent} />{animate ? <animateTransform attributeName="transform" type="rotate" dur="2.8s" values="-8 108 64;8 108 64;8 108 64;-8 108 64" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}</g></>;
  }
  if (engine === "channel-mixer") {
    return <>{frame}<circle cx="69" cy="38" r="12" fill={COLOR.accent} opacity=".8" /><circle cx="69" cy="66" r="12" fill={COLOR.cool} opacity=".8" /><circle cx="99" cy="52" r="12" fill={COLOR.fg2} opacity=".75" /><path d="M82 38 139 52M82 66l57-14M111 52h28" stroke={COLOR.fg2} strokeDasharray="5 4" strokeWidth="2" /><circle cx="150" cy="52" r={animate ? "10" : "17"} fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2">{animate ? <animate attributeName="r" dur="2.4s" values="9;18;18;9" keyTimes="0;.42;.72;1" repeatCount="indefinite" /> : null}</circle></>;
  }
  if (engine === "gradient-map") {
    return <>{frame}<g>{[0,1,2,3,4].map((index)=><rect key={index} x={53+index*22} y="31" width="23" height="22" fill={index<2?COLOR.canvas:index===2?COLOR.fg3:index===3?COLOR.cool:COLOR.accent} stroke={COLOR.lineStrong} />)}</g><path d="M54 70h108" stroke={COLOR.fg3} strokeWidth="8" /><path d="M54 70h108" stroke={COLOR.accent} strokeDasharray="108" strokeDashoffset={animate ? "108" : "0"} strokeWidth="8">{animate ? <animate attributeName="stroke-dashoffset" dur="2.5s" values="108;0;0" keyTimes="0;.72;1" repeatCount="indefinite" /> : null}</path></>;
  }
  if (engine === "gaussian-blur" || engine === "blur") {
    const radius = engine === "gaussian-blur" ? 24 : 18;
    return <>{frame}<circle cx="87" cy="52" r={radius} fill={COLOR.accentSoft} stroke={COLOR.accent} strokeWidth="2" /><circle cx="129" cy="52" r={radius} fill={COLOR.cool} opacity=".28" /><circle cx="108" cy="52" r={animate ? "8" : `${radius + 4}`} fill={COLOR.accentSoft} opacity={animate ? ".25" : ".72"}>{animate ? <><animate attributeName="r" dur="2.7s" values={`8;${radius+6};${radius+6};8`} keyTimes="0;.42;.72;1" repeatCount="indefinite" /><animate attributeName="opacity" dur="2.7s" values=".2;.72;.72;.2" keyTimes="0;.42;.72;1" repeatCount="indefinite" /></> : null}</circle></>;
  }
  if (engine === "motion-blur") {
    return <>{frame}{[0,1,2,3].map((index)=><path key={index} d={`M54 ${36+index*11}h${68+index*9}`} stroke={index===3?COLOR.accent:COLOR.fg3} strokeLinecap="round" strokeWidth={index===3?5:3} opacity={index===3?1:.4} />)}<path d="m144 30 18 22-18 22" fill="none" stroke={COLOR.accent} strokeDasharray={animate ? "70" : undefined} strokeDashoffset={animate ? "70" : undefined} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3">{animate ? <animate attributeName="stroke-dashoffset" dur="2.1s" values="70;0;0" keyTimes="0;.7;1" repeatCount="indefinite" /> : null}</path></>;
  }
  if (engine === "sharpen") {
    return <>{frame}<path d="m56 73 32-37 20 22 18-19 34 34" fill="none" stroke={COLOR.fg3} strokeWidth="7" opacity=".25" /><path d="m56 73 32-37 20 22 18-19 34 34" fill="none" stroke={COLOR.accent} strokeDasharray="152" strokeDashoffset={animate ? "152" : "0"} strokeLinejoin="miter" strokeWidth="2.5">{animate ? <animate attributeName="stroke-dashoffset" dur="2.4s" values="152;0;0" keyTimes="0;.7;1" repeatCount="indefinite" /> : null}</path></>;
  }
  if (engine === "noise") {
    const dots = [[55,30],[69,47],[84,68],[98,35],[112,57],[128,28],[143,48],[158,71],[61,73],[151,34],[123,75],[91,51]];
    return <>{frame}{dots.map(([cx,cy],index)=><circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={2+(index%3)} fill={index%2?COLOR.accent:COLOR.fg2} opacity={animate?".3":".9"}>{animate ? <animate attributeName="opacity" dur={`${.8+(index%4)*.2}s`} values=".2;1;.2" repeatCount="indefinite" /> : null}</circle>)}</>;
  }
  return <>{frame}<path d="M46 25h58v54H46Z" fill={COLOR.fg} stroke={COLOR.fg2} /><path d="M104 25h58v54h-58Z" fill={COLOR.canvas} stroke={COLOR.fg2} /><circle cx="77" cy="52" r="13" fill={COLOR.canvas} /><circle cx="133" cy="52" r="13" fill={COLOR.fg} /><path d="M94 18h28m0 0-7-6m7 6-7 6M122 86H94m0 0 7-6m-7 6 7 6" fill="none" stroke={COLOR.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" opacity={animate?".3":"1"}>{animate ? <animate attributeName="opacity" dur="1.3s" values=".25;1;.25" repeatCount="indefinite" /> : null}</path></>;
}

export function FilterPreview({ animate, clipId, variant }: { animate: boolean; clipId: string; variant: string }): ReactElement {
  const engine = filterPreviewEngine(variant);
  if (engine) return <FilterEnginePreview animate={animate} engine={engine} />;
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect x="43" y="17" width={animate ? "0" : "112"} height="68">
            {animate ? (
              <animate attributeName="width" dur="3.2s" values="0; 112; 112; 0" keyTimes="0; .45; .67; 1" repeatCount="indefinite" />
            ) : null}
          </rect>
        </clipPath>
      </defs>
      <rect x="43" y="17" width="112" height="68" rx="6" fill={COLOR.raised} stroke={COLOR.lineStrong} />
      <circle cx="69" cy="38" r="8" fill={COLOR.fg3} />
      <path d="m47 78 30-29 20 18 14-14 40 25Z" fill={COLOR.fg3} opacity=".55" />
      <g clipPath={`url(#${clipId})`}>
        <rect x="43" y="17" width="112" height="68" fill={COLOR.accentSoft} />
        <circle cx="69" cy="38" r="8" fill={COLOR.accent} />
        <path d="m47 78 30-29 20 18 14-14 40 25Z" fill={COLOR.cool} opacity=".78" />
        <path d="M47 78 77 49l20 18" fill="none" stroke={COLOR.fg} strokeLinecap="round" strokeWidth="2" />
      </g>
      <g transform={animate ? undefined : "translate(155 0)"}>
        <path d="M0 13v76" stroke={COLOR.fg} strokeWidth="2" />
        <rect x="-5" y="42" width="10" height="18" rx="3" fill={COLOR.accent} stroke={COLOR.canvas} strokeWidth="2" />
        {animate ? (
          <animateTransform
            attributeName="transform"
            type="translate"
            dur="3.2s"
            values="43 0; 155 0; 155 0; 43 0"
            keyTimes="0; .45; .67; 1"
            calcMode="spline"
            keySplines=".16 1 .3 1; .16 1 .3 1; .16 1 .3 1"
            repeatCount="indefinite"
          />
        ) : null}
      </g>
      <g fill="none" stroke={COLOR.fg2} strokeLinecap="round" strokeWidth="1.75">
        <path d="M173 29h18M173 50h18M173 71h18" />
        <circle cx="181" cy="29" r="3" fill={COLOR.card} />
        <circle cx="186" cy="50" r="3" fill={COLOR.card} />
        <circle cx="177" cy="71" r="3" fill={COLOR.card} />
      </g>
    </>
  );
}
