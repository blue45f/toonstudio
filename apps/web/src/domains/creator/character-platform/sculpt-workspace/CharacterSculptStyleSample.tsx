import { useId } from "react";

import type { CharacterRecipeColors } from "./character-sculpt-contract";
import { normalizeCharacterHex } from "./character-sculpt-precision";
import type { ToonMaterialSettings } from "./character-toon-material-uniforms";

interface Props {
  readonly colors: CharacterRecipeColors;
  readonly material: ToonMaterialSettings;
}

/** 같은 도해에만 적용해서 모델의 포즈와 조명에 관계없이 선색과 그림자 경계를 비교한다. */
export function CharacterSculptStyleSample({ colors, material }: Props) {
  const id = useId();
  const toon = material.shaderMode !== "modeling";
  const skin = normalizeCharacterHex(colors.skin ?? "") ?? "#f4cfb7";
  const hair = normalizeCharacterHex(colors.hairBase ?? "") ?? "#413a52";
  const shade = (toon && normalizeCharacterHex(material.shadeColorHex ?? "")) || "#a35667";
  const rim = (toon && normalizeCharacterHex(material.rimColorHex ?? "")) || "#fff1cf";
  const rimStart = toon ? 0.4 * (1 - material.rLightPos) : 0.25;
  const ink = (toon && normalizeCharacterHex(material.outlineColorHex ?? "")) || "#302437";
  const shirt = normalizeCharacterHex(colors.top ?? "") ?? "var(--color-fg-3)";
  const iris = normalizeCharacterHex(colors.iris ?? "") ?? ink;
  const edge = toon ? 0.94 - material.shadePos * 0.72 : 0.55;
  const blur = toon ? material.shadeWidth * 0.58 : 0.56;
  const width = toon ? 1.8 * (material.outlineScale ?? 1) : 0;
  const pressure = material.outlinePressure ? 1.15 : 1;
  const hairWidth = material.disableHairInline ? width : width * pressure;
  const face = "M33 22 Q37 11 54 11 Q75 12 75 33 L73 42 Q69 50 55 58 Q51 60 48 58 Q32 48 32 38 Z";
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 112 72" className="block h-full w-full">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2=".4">
          <stop offset={Math.max(0, edge - blur)} stopColor={shade} stopOpacity="0" />
          <stop offset={Math.min(1, edge + blur)} stopColor={shade} stopOpacity=".66" />
        </linearGradient>
      </defs>
      <circle cx="56" cy="38" r="33" fill={rim} opacity=".58" />
      <g stroke={ink} strokeLinecap="round" strokeLinejoin="round" strokeWidth={width * pressure}>
        <path fill={hair} strokeWidth={hairWidth} d="M31 26 Q18 51 28 66 L35 60 L37 69 L81 67 L79 60 L88 63 Q80 45 81 31Z" />
        <path fill={skin} d="M43 45 L43 58 L29 68 L53 75 L78 69 L64 58 L64 43Z" />
        <path fill={shade} stroke="none" opacity=".56" d="M44 50 L64 49 L63 58 L49 64 L44 59Z" />
        <path fill={shirt} d="M16 75 Q18 68 41 59 L51 72 L65 58 Q88 64 94 75Z" />
        <path fill="var(--color-on-scrim)" d="M31 64 L41 57 L51 72 L34 69Z M51 72 L65 57 L76 63 L72 69Z" />
        <path fill={skin} d="M70 33 Q83 29 76 43 L68 46Z" />
        <path fill={skin} d={face} />
        <path fill={"url(#" + id + ")"} stroke="none" d={face} />
        <path fill={hair} strokeWidth={hairWidth}
          d="M28 42 Q16 20 34 10 Q43 2 56 5 Q72 1 81 18 Q89 30 76 50 L73 36 L65 22 L67 31 Q55 26 49 16 Q44 27 32 29 L33 46Z" />
        <path fill="none" stroke={rim} opacity={toon ? 0.25 + material.rLightWidth * 0.65 : 0.18}
          pathLength={1} strokeDasharray=".6 1" strokeDashoffset={-rimStart}
          strokeWidth={toon ? 1 + 3 * material.rLightWidth : 1} d="M59 8 Q83 10 79 33" />
        <path fill="none" stroke={hair} strokeWidth="1.7" d="M35 31 Q39 28 44 30 M54 30 Q59 28 64 30" />
        <path fill="var(--color-on-scrim)" strokeWidth="1" d="M35 36 Q40 32 45 36 Q41 42 36 39Z M54 36 Q59 32 65 35 Q60 42 55 39Z" />
        <g fill={iris} stroke="none">
          <ellipse cx="40" cy="37" rx="2.7" ry="3.1" />
          <ellipse cx="59" cy="37" rx="2.9" ry="3.2" />
          <circle cx="39" cy="36" r=".9" fill="var(--color-on-scrim)" />
          <circle cx="58" cy="36" r=".9" fill="var(--color-on-scrim)" />
        </g>
        <path fill="none" strokeWidth="1.7" d="M34 35 Q40 32 45 36 M54 36 Q59 32 66 34" />
        <path fill="none" strokeWidth="1.25" stroke={shade} d="M48 39 L46 43 L48 44 M46 49 Q51 51 56 47" />
      </g>
    </svg>
  );
}
