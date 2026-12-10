// 종이·먹·밑그림·별색 판 다섯 — 화면 토큰(apps/web/src/app/styles/print-tokens.css)과 같은 정본 값.

/** oklch → sRGB hex. */
export function oklchHex(l, c, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return `#${lin.map((v) => {
    const clamped = Math.min(1, Math.max(0, v));
    const srgb = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
    return Math.round(srgb * 255).toString(16).padStart(2, "0");
  }).join("")}`;
}

export const PAPER = oklchHex(0.955, 0.012, 85);
export const PAPER_BACK = oklchHex(0.885, 0.016, 80);
export const INK = oklchHex(0.17, 0.01, 60);
/** 밑그림 파랑 — 판이 아니라 지워질 연필 선. 판 색과 다른 값이라 "판 색 선 0" 규칙에 걸리지 않는다. */
export const SKETCH = oklchHex(0.7, 0.1, 238);

/** 그림마다 별색은 하나. 휴는 270~320°(보라)를 피한다. */
export const SPOTS = {
  vermilion: { id: "vermilion", hex: oklchHex(0.645, 0.195, 36), hue: 36 },
  teal: { id: "teal", hex: oklchHex(0.64, 0.115, 192), hue: 192 },
  amber: { id: "amber", hex: oklchHex(0.79, 0.155, 74), hue: 74 },
  blue: { id: "blue", hex: oklchHex(0.6, 0.135, 250), hue: 250 },
  green: { id: "green", hex: oklchHex(0.67, 0.15, 150), hue: 150 },
};

export const PLATE_ORDER = ["vermilion", "teal", "amber", "blue", "green"];

/** 별색 판이 먹 판에서 살짝 어긋난 핀 어긋남(960 기준 +0.25%·−0.19%). */
export const MISREGISTER = "translate(2.4 -1.8)";
