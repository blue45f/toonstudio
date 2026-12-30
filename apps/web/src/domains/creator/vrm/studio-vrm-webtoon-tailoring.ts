import type { ArtStylePack } from "@toonstudio/studio-project-model/character-art-style";
import type { AvatarForgeState } from "./studio-vrm-avatar-forge";

type Tone = readonly [number, number, number];

const ivory: Tone = [0.99, 0.949, 0.875];
const porcelain: Tone = [0.995, 0.982, 0.968];
const pearl: Tone = [0.91, 0.86, 0.8];
const jade: Tone = [0.16, 0.405, 0.4];
const wine: Tone = [0.52, 0.165, 0.21];
const brass: Tone = [0.87, 0.654, 0.36];
const slate: Tone = [0.245, 0.273, 0.365];
const navy: Tone = [0.147, 0.182, 0.25];
const seam: Tone = [0.096, 0.107, 0.15];
const ochre: Tone = [0.72, 0.409, 0.17];
const rose: Tone = [0.78, 0.445, 0.486];

function palette(style: ArtStylePack, id: string) {
  if (style.id === "sd-chibi") return { kind: "sailor", fabric: porcelain, lining: navy, trim: rose };
  if (style.id === "kr-webtoon-action") return {
    kind: "track", fabric: navy, lining: slate,
    trim: id === "ink-twin" ? rose : id === "hero-crop" ? ochre : jade,
  };
  if (["romance-long", "hime-noble", "wave-diva", "elegant-bun", "fiery-long"].includes(id)) {
    return { kind: "coat", fabric: id === "fiery-long" ? wine : slate, lining: navy, trim: brass };
  }
  if (["sakura-bun", "pop-twin", "twin-braid-village"].includes(id)) {
    return { kind: "sailor", fabric: ivory, lining: id === "pop-twin" ? navy : jade, trim: wine };
  }
  return { kind: "blouse", fabric: ivory, lining: pearl, trim: id === "mint-bob" ? jade : wine };
}

/** Front of the torso is u=.25. Both sleeve islands sit in the strip below the torso. */
export function webtoonTop(state: AvatarForgeState, style: ArtStylePack) {
  const { kind, fabric, lining, trim } = palette(style, state.presetId ?? "");
  return (u: number, v: number): Tone => {
    if (v < 0.2) {
      const cuff = v / 0.18;
      if (cuff > 0.95 || (cuff > 0.8 && cuff < 0.84)) return trim;
      return cuff > 0.74 ? lining : fabric;
    }
    const t = (v - 0.22) / 0.78;
    const d = Math.abs(u - 0.25);
    if (d >= 0.25) return t > 0.87 ? lining : fabric;
    const x = Math.min(1, Math.sin(d * Math.PI * 2) ** 0.86);
    const opening = t - 0.58 - 0.73 * x;
    const button = (y: number) => Math.hypot(x * 0.42, t - y) < 0.019;
    if (kind === "track") {
      if (x < 0.034 && t < 0.72) return x < 0.015 ? pearl : seam;
      if (x > 0.87 && t > 0.28 || t > 0.93) return lining;
      if (t > 0.72 && x < (t - 0.72) * 1.2) return ivory;
      if (Math.abs(t - 0.45 - x * 0.18) < 0.019) return trim;
      if (Math.abs(t - 0.5 - x * 0.18) < 0.009) return porcelain;
      return fabric;
    }
    if (kind === "sailor") {
      if (t < 0.51) return fabric;
      if (x < 0.069 && t < 0.66) return trim;
      if (opening > 0.065) return porcelain;
      if (Math.abs(opening) < 0.012 && x < 0.5) return porcelain;
      return x < 0.22 + (t - 0.51) * 1.4 ? lining : fabric;
    }
    if (kind === "coat") {
      if (opening > 0.1) return ivory;
      if (Math.abs(opening - 0.07) < 0.014 || button(0.51) || button(0.36)) return brass;
      if (t > 0.52 && x < (t - 0.52) * (t > 0.76 ? 1.55 : 1.95)) return lining;
      return x < 0.016 ? seam : fabric;
    }
    if (t > 0.72 && x < (t - 0.72) * 1.03) return pearl;
    if (x < 0.085 && t > 0.65 && t < 0.76) return trim;
    if (x < 0.09 && x > 0.013 && Math.abs(t - 0.67 + 1.12 * x) < 0.045) return trim;
    const collar = 0.71 - x * 0.33 + Math.max(0, x - 0.28) * 1.39;
    if (x > 0.063 && t > collar) return t - collar > 0.027 ? porcelain : pearl;
    if (button(0.57) || button(0.415) || button(0.26)) return brass;
    return x < 0.036 && t < 0.7 ? lining : fabric;
  };
}
