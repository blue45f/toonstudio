import type { ReactElement } from "react";

// 작은 카드에서도 윤곽과 특징이 구별되도록 한 소품의 선을 한 경로에 모은다.
const propPaths: Readonly<Record<string, string>> = {
  "stage-prop-school-desk": "M19 22l8-9h42l8 9v5H19zM19 22h58M25 27v22h5V27m36 0v22h5V27M30 37h36M44 32h8",
  "stage-prop-vending-machine": "M31 7h34v45H31zM36 12h24v18H36zM36 21h24M41 17v1m7-1v1m7-1v1M41 26v1m7-1v1m7-1v1M55 35h5M38 41h20v6H38z",
  "stage-prop-neon-bench": "M18 14h60v13H18zM18 21h60M23 27v5l-8 6v4h66v-4l-8-6v-5M23 32h50M15 38h66M23 42v6h5v-6m40 0v6h5v-6",
  "stage-prop-rune-chest": "M21 48V26q0-14 11-14h32q11 0 11 14v22zM21 28h21m12 0h21M42 24h12v12H42zM48 29v2M31 48V28q0-16 7-16m27 36V28q0-16-7-16M21 43h54",

  "original-3d-blackboard":
    "M12 8h72v32H12zM18 13h60v22H18zM24 40v9m48-9v9M18 49h12m36 0h12M24 20h12m-12 6h18M56 34h12",
  "original-3d-chair":
    "M33 7q15-4 30 0l-1 13q-14 3-28 0zM35 20v7m26-7v7M35 27h26l6 7v4H29v-4zM29 34h38M32 38l-2 13m34-13 2 13M38 38v8m20-8v8",
  "original-3d-desk":
    "M13 24l10-10h50l10 10v5H13zM13 24h70M19 29v21h4V29m50 0v21h4V29M29 29v10h38V29M30 39v6m36-6v6M62 18h5",
  "original-3d-round-table":
    "M17 18a31 10 0 1 0 62 0a31 10 0 1 0-62 0M17 18v4q0 10 31 10t31-10v-4M45 32v12m6-12v12M44 42q-18 5-8 8t24 0q10-3-8-8",
  "original-3d-sofa":
    "M18 28V17q0-6 6-6h48q6 0 6 6v11M48 12v15M22 40V29Q10 18 9 30v14h78V30q-1-12-13-1v11M22 30q13-5 26 0 13-5 26 0M48 30v9M22 39h52M17 44v5h6v-5m50 0v5h6v-5",
  "original-3d-adaptive-power-wheelchair":
    "M17 9h8l5 19M25 9h7l4 16h21q3 0 3 3v3H40M35 18h19v-5M43 18v7M52 11a2 2 0 1 0 4 0a2 2 0 1 0-4 0"
    + "M20 40a12 12 0 1 0 24 0a12 12 0 1 0-24 0M28 40a4 4 0 1 0 8 0a4 4 0 1 0-8 0"
    + "M44 40h16M54 46a6 6 0 1 0 12 0a6 6 0 1 0-12 0M60 30l10 9h9v5H66M47 35h6",
  "original-3d-arcade-game-cabinet":
    "M30 6h36v7l-3 15 5 7v5h-3v13H31V40h-3v-5l5-7-3-15zM40 9.5h16M30 13h36M45 17l7 4-7 4z"
    + "M33 28h30M28 35h40M31 40h34M39 35v-4m12 1h1m5 0h1M44 45h8v3h-8z",
  "original-3d-bathtub":
    "M17 24h62a3 3 0 0 1 0 6H17a3 3 0 0 1 0-6zM19 30l3 8q2 8 11 8h30q9 0 11-8l3-8M30 46l-3 5M66 46l3 5"
    + "M26 24V14a6 6 0 0 1 12 0v2M35 16h6M21 19h5M52 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M65 9a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
  "original-3d-bonsai-tree":
    "M30 40h36v4H30zM33 44l4 8h22l4-8M43 40q11-6 3-11c-7-5-2-10 5-13M51 40q9-7 1-13c-5-4-3-8 3-11"
    + "M33 25q4 6 15 6M55 31q6 1 12-4M43 16c-4-3 0-7 5-6q4-7 11-2c6-2 12 4 7 8z"
    + "M22 25c-4-3 0-8 5-7q4-6 9 0q7 0 4 7zM58 27q-3-5 4-6q5-5 9 0q8 0 5 6z",
  "original-3d-campfire":
    "M38 36c-8-5-7-12-3-17q2 6 6 5q-2-10 8-18q-1 11 6 15q4-3 4-7c8 10 6 18-1 22zM43 36q-2-5 5-11q7 6 5 11"
    + "M26 38l44 10-2 6-44-10zM54 44l16-6 2 6-8 3M42 48l-14 6-2-6 6-2M26 23l-2-4M70 15l2-4",
  "original-3d-cyberpunk-hoverbike":
    "M14 17l18 2 6 5h11l7-8h12l15 11-5 6H27L14 23zM55 17l-5-7h-6M61 22h7l6 5H57zM29 27h9"
    + "M27 33h-5l-4 6h20l4-6M57 33l4 6h19l-4-6M21 44h14m29 0h13M24 49h8m35 0h7M10 30h6",
  "original-3d-cyberpunk-motorcycle":
    "M15 40a11 11 0 1 0 22 0a11 11 0 1 0-22 0M22 40a4 4 0 1 0 8 0a4 4 0 1 0-8 0"
    + "M59 40a11 11 0 1 0 22 0a11 11 0 1 0-22 0M66 40a4 4 0 1 0 8 0a4 4 0 1 0-8 0"
    + "M30 40l10-4 5 4h8l8-15M68 36L55 11h-7M60 20l8-2 4 7h-9"
    + "M34 32L24 23h-7l-3-6 18 3 6 4h5l6-5h10M34 32h23",
  "original-3d-fireplace":
    "M19 9h58v6H19zM24 15v31M72 15v31M19 46h58v6H19zM34 46V34a14 12 0 0 1 28 0v12"
    + "M24 25h7M24 36h10M65 25h7M62 36h10M42 46q-4-6 5-16q0 6 4 8l3-4q4 7 0 12",
  "original-3d-grandfather-clock":
    "M34 28V16Q34 5 48 5t14 11v12zM40 17a8 8 0 1 0 16 0a8 8 0 1 0-16 0M48 12v5l4 2"
    + "M37 28v21M59 28v21M48 28v9M44 41a4 4 0 1 0 8 0a4 4 0 1 0-8 0M33 49h30v5H33z",
  "original-3d-hanging-sign":
    "M19 6v47M19 12h59M19 23l11-11M39 12v10M67 12v10M34 22h38q0 6 6 6v15q-6 0-6 6H34q0-6-6-6V28q6 0 6-6z"
    + "M53 28q1 6 7 7q-6 1-7 8q-1-7-7-8q6-1 7-7zM36 35h5m24 0h5",
  "original-3d-kitchen-stove":
    "M22 22l7-15h38l7 15v29H22zM36 12h6m12 0h6M31 17h10m14 0h10M22 22h52M22 30h52"
    + "M30 26h3m8 0h3m8 0h3m8 0h3M31 35h34v11H31zM40 39h16",
  "original-3d-mailbox":
    "M29 39V17q0-9 9-9h20q9 0 9 9v22zM36 16h24M38 22h20v11H38zM38 22l10 7 10-7"
    + "M44 39v9M52 39v9M38 48h20l4 5H34z",
  "original-3d-mech-turret":
    "M20 45h50l5 6H15zM31 45l3-8h22l3 8M22 30l5-13h21l11 11v9H22zM30 17v-6h9v6"
    + "M34 27a5 5 0 1 0 10 0a5 5 0 1 0-10 0M52 21l21-11M58 27l19-10M72 8l7-3 6 12-7 3z",
  "original-3d-robot-pet":
    "M39 13H24q-6 0-6 5v8q0 6 6 6h14q5 0 5-5M22 13V6l9 7M18 22h-5v5h5"
    + "M25 20v3m8-3v3M39 13v10q0 5 7 3v-8q0-5-7-5M46 23h16q9 0 9 9v9H36v-9"
    + "M70 28q10-1 11-11M39 41l-3 10h10l3-10M60 41v10h10V41M53 32h7",
  "original-3d-royal-throne":
    "M31 32l-3-22 12 8 8-12 8 12 12-8-3 22M48 22l5 5-5 5-5-5zM32 36h32M28 45h40"
    + "M32 45V34a5 5 0 0 0-10 0v4l6 7v7h6v-7M64 45V34a5 5 0 0 1 10 0v4l-6 7v7h-6v-7",
  "original-3d-scifi-drone-bot":
    "M12 15a11 5 0 1 0 22 0a11 5 0 1 0-22 0M62 15a11 5 0 1 0 22 0a11 5 0 1 0-22 0"
    + "M12 45a11 5 0 1 0 22 0a11 5 0 1 0-22 0M62 45a11 5 0 1 0 22 0a11 5 0 1 0-22 0"
    + "M30 19l6 6M66 19l-6 6M30 41l6-6M66 41l-6-6M39 21h18l5 9-5 9H39l-5-9zM44 30a4 4 0 1 0 8 0a4 4 0 1 0-8 0",
  "original-3d-steampunk-airship":
    "M21 23C21 5 75 3 82 23C75 43 21 41 21 23zM22 18l-10-7v23l10-6M21 23h61M42 10q-11 13 0 26M60 10q11 13 0 26"
    + "M36 35l4 12h17l5-11M45 42h8M39 43H27M27 37v12",
  "original-3d-street-food-cart":
    "M17 17l7-10h48l7 10q-6 10-12 0q-6 10-12 0q-7 10-14 0q-6 10-12 0q-6 10-12 0z"
    + "M29 17l4-10M41 17l1-10M55 17l-1-10M67 17L63 7M25 22v11M71 22v11"
    + "M18 33h60v5H18zM22 38v6h4M34 44h40v-6M65 44v9M25 48a5 5 0 1 0 10 0a5 5 0 1 0-10 0M40 33v-6h16v6M36 27h24",
  "original-3d-street-lamp":
    "M48 7l4 5-4 5-4-5zM48 17v27M21 18a9 9 0 1 0 18 0a9 9 0 1 0-18 0M57 18a9 9 0 1 0 18 0a9 9 0 1 0-18 0"
    + "M25 27h10M61 27h10M30 27q1 10 18 10q17 0 18-10M39 52l4-8h10l4 8M35 52h26",
  "original-3d-tea-set":
    "M28 22q-13 8-6 19q2 5 8 5h12q6 0 8-6q4-11-6-18zM24 26C7 18 7 43 22 40M26 22q10-10 20 0"
    + "M36 17v-5m-3 0h6M49 28l7-8h7l-5 10-7 7M30 38q1-8 11-8q-1 8-11 8z"
    + "M61 33h17q0 11-8 11q-9 0-9-11zM78 35q10-2 5 5l-7 1M58 48h24M69 28c5-4-4-6 1-11",
  "original-3d-traffic-light":
    "M41 5h14q4 0 4 4v32q0 4-4 4H41q-4 0-4-4V9q0-4 4-4z"
    + "M44 13a4 4 0 1 0 8 0a4 4 0 1 0-8 0M44 25a4 4 0 1 0 8 0a4 4 0 1 0-8 0M44 37a4 4 0 1 0 8 0a4 4 0 1 0-8 0"
    + "M37 10h-8l8 8M37 22h-8l8 8M37 34h-8l8 8M59 10h8l-8 8M59 22h8l-8 8M59 34h8l-8 8M48 45v8M40 53h16",
  "original-3d-wishing-well":
    "M20 18L48 5l28 13zM28 18v18M68 18v18M28 24h48v5M48 24v5M41 29h14l-2 7H43z"
    + "M22 36h52v5H22zM25 41v12h46V41M25 47h46M35 41v6M60 41v6M48 47v6",
};

export function stagePropIllustration(id: string): ReactElement | undefined {
  const path = propPaths[id];
  if (typeof path !== "string") return undefined;
  return (
    <svg aria-hidden viewBox="0 0 96 60" className="aspect-[80/51] w-full bg-accent-soft text-accent"
      fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  );
}
