import { useId } from "react";

import type { StudioBg3dAssistantOutputStyle } from "./studio-bg3d-scene-assistant";

/** 촬영하기 전에도 네 가지 출력 방식의 차이를 같은 구도에서 보여 주는 정류장 예시다. */
export function StudioBg3dStyleSample({ style }: { readonly style: StudioBg3dAssistantOutputStyle }) {
  const dots = useId();
  const line = style === "line";
  const tone = style === "tone";
  const fill = (color: string, gray: string) => line ? "#fff" : tone ? gray : color;
  const ink = tone ? "#31303c" : line ? "#363342" : "#223d4a";
  const frame = fill("#24595e", "#585761");
  const glass = fill("#b5d6ca", "#eeeef1");
  const accent = fill("#d85d38", "#747480");
  return (
    <svg aria-hidden="true" viewBox="0 0 176 94" preserveAspectRatio="xMidYMid slice" width="176" height="94">
      {tone && <defs>
        <pattern id={dots} patternUnits="userSpaceOnUse" width="3" height="3" patternTransform="rotate(30)">
          <circle cx="1.5" cy="1.5" r="0.7" fill={ink} />
        </pattern>
      </defs>}
      <path d="M0 0H176V94H0Z" fill="var(--color-on-scrim)" />
      <g opacity={style === "reference" ? 0.55 : 1} strokeLinejoin="round" strokeLinecap="round" stroke={ink}>
        <path d="M0 0H176V94H0Z" fill={fill("#ffdfaf", "#f6f6fa")} stroke="none" />
        <circle cx="147" cy="19" r="13" fill={fill("#fffcf3", "#fafafa")} stroke={line ? ink : "none"} />
        <path d="M-2 32L16 30V18L39 15V41L98 35V20L127 24V42H141V29L157 25V12H178V69H-2Z"
          fill={fill("#d8b5ac", "#c4c4cd")} stroke={line ? ink : "none"} strokeWidth="0.6" />
        <path d="M2 22Q18 5 33 32Q47 21 59 49L45 64H-2V22ZM129 52Q128 30 148 40Q161 14 180 31V65H136Z"
          fill={fill("#7c9f74", "#b0afb9")} stroke={line ? ink : "none"} />
        <path d="M0 63H176V94H0" fill={fill("#eac2a2", "#dfdfe3")} />
        <path d="M15 73L112 67L162 83L74 88Z" fill={fill("#c08b78", "#a1a0a9")} stroke="none" />
        <path d="M0 82L176 74M36 67L20 94M115 65L143 94" opacity=".45" fill="none" strokeWidth=".65" />
        <path d="M30 31L113 25V67L30 71Z" fill={glass} />
        <path d="M44 54L71 27H82L55 54H44ZM88 51L117 22V27L93 51Z" fill="var(--color-on-scrim)" opacity=".64" stroke="none" />
        <path d="M66 29V68M93 28V68M32 60L113 56" strokeWidth="1.7" fill="none" />
        <path d="M26 29H31V76H26ZM111 25H116V72H111Z" fill={frame} strokeWidth="1.5" />
        <path d="M14 34L21 22L111 15L125 23V30L14 37Z" fill={frame} strokeWidth="1.7" />
        <path d="M14 34L125 26V30L14 37Z" fill={fill("#efaa53", "#d7d6df")} />
        <path d="M36 33L42 20M65 31L69 18M97 28L100 16" strokeWidth=".8" fill="none" />
        <g transform="translate(40 55) skewY(-3)">
          <path d="M2 11H6V22H2ZM49 11H53V22H49Z" fill={frame} />
          <path d="M1 0H55V9H1ZM-3 10H59V14H-3Z" fill={fill("#cc7a46", "#8b8a95")} />
          <path d="M2 4H54" fill="none" strokeWidth=".7" />
        </g>
        <path d="M126 40L150 37L156 40V75L150 78L126 76Z" fill={accent} strokeWidth="1.3" />
        <path d="M150 37V78L156 75V40Z" fill={fill("#af4532", "#4a4955")} />
        <path d="M129 43L147 42V56H129ZM131 68H145V72H131Z" fill={fill("#fff4d9", "#ebebed")} />
        <path d="M129 49H147M143 61H147M133 45V47M138 45V47M143 45V47M133 52V54M138 52V54M143 52V54" strokeWidth="1.65" />
        <path d="M12 51V79" strokeWidth="2" />
        <circle cx="12" cy="47" r="7" fill={accent} strokeWidth="1.3" />
        <path d="M9 47H15" stroke={line ? ink : "white"} strokeWidth="2.3" />
        {tone && <path fill={`url(#${dots})`} stroke="none" opacity=".75"
          d="M0 0H136L42 94H0ZM98 94L176 16V94Z" />}
      </g>
    </svg>
  );
}
