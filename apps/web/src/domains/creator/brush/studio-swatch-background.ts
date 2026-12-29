/** 획과 도형의 불투명도를 같은 바탕에서 비교한다. */
export const studioSwatchBackground = {
  backgroundColor: "var(--color-on-scrim)",
  backgroundImage: "conic-gradient(color-mix(in oklch, var(--color-on-scrim) 84%, var(--color-scrim)) 25%, transparent 0 50%, color-mix(in oklch, var(--color-on-scrim) 84%, var(--color-scrim)) 0 75%, transparent 0)",
  backgroundSize: "16px 16px",
} as const;
