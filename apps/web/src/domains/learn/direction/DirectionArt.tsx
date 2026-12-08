import { useId } from "react";
import "./direction-art.css";

export interface DirectionArtProps {
  label?: string;
  mood?: number;
  intensity?: number;
  light?: number;
  grayscale?: boolean;
}

/** 툰스튜디오에서 직접 만든 학습 도식. 외부 작품 이미지와 무관하다. */
export function DirectionArt({ label, mood = 0, intensity = 65, light = 1, grayscale = false }: DirectionArtProps) {
  const id = useId().replace(/:/gu, "");
  const amount = Math.max(0, Math.min(100, intensity)) / 100;
  const palettes = [
    ["var(--direction-art-day-sky)", "var(--direction-art-day-ground)", "var(--direction-art-day-ink)"],
    ["var(--direction-art-soft-sky)", "var(--direction-art-soft-ground)", "var(--direction-art-soft-ink)"],
    ["var(--direction-art-night-sky)", "var(--direction-art-night-ground)", "var(--direction-art-night-ink)"],
  ];
  const palette = palettes[light] ?? palettes[1];
  const sky = palette[0];
  const ground = palette[1];
  const ink = palette[2];
  const eyeY = 122 + (mood === 1 ? 4 * amount : 0);
  const mouth = mood === 0
    ? `M 138 146 Q 157 ${148 + 24 * amount} 176 146`
    : mood === 1 ? `M 138 154 Q 157 ${151 - 18 * amount} 176 154`
      : mood === 3 ? "M 151 147 a 7 11 0 1 0 14 0 a 7 11 0 1 0 -14 0"
        : "M 142 150 Q 157 148 172 150";
  return <svg viewBox="0 0 360 280" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className="direction-art" style={grayscale ? { filter: "grayscale(1)" } : undefined}>
    <defs>
      <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="1" y2="1"><stop stopColor={sky} /><stop offset="1" stopColor={ground} /></linearGradient>
    </defs>
    <rect width="360" height="280" rx="18" fill={`url(#${id}-sky)`} />
    <circle cx="294" cy="56" r="23" fill={light === 2 ? "var(--direction-art-moon)" : "var(--direction-art-sun)"} />
    <path d="M0 208 65 154 112 182 202 103 266 167 315 125 360 166V280H0Z" fill={ink} opacity=".22" />
    <path d="M0 233 360 205V280H0Z" fill={ground} />
    <path d="M 65 276 Q 71 183 126 173 L 186 173 Q 240 186 246 276" fill="var(--direction-art-coat)" stroke={ink} strokeWidth="3" />
    <path d="M123 172 158 200 192 172 184 218 156 235 128 213Z" fill="var(--direction-art-neck)" stroke={ink} strokeWidth="2" />
    <path d="M108 85 Q 150 44 197 83 L 197 131 Q 190 177 157 183 Q 119 175 108 132Z" fill="var(--direction-art-skin)" stroke={ink} strokeWidth="3" />
    <path d="M106 120 Q 87 54 145 45 Q 213 35 212 116 L 184 88 170 105 140 82 107 126Z" fill={ink} />
    <path d={`M122 ${eyeY - 15 - (mood === 2 ? 6 * amount : 0)} l20 ${mood === 2 ? 10 * amount : -3} M169 ${eyeY - 16} l20 ${mood === 2 ? -10 * amount : 3}`} stroke={ink} strokeWidth="4" strokeLinecap="round" />
    {mood === 0 ? <path d={`M124 ${eyeY + 3}q8 -9 16 0 M172 ${eyeY + 3}q8 -9 16 0`} stroke={ink} strokeWidth="3" fill="none" /> : <>
      <ellipse cx="132" cy={eyeY} rx={mood === 3 ? 5 : 3} ry={mood === 3 ? 8 : 4} fill={ink} />
      <ellipse cx="179" cy={eyeY} rx={mood === 3 ? 5 : 3} ry={mood === 3 ? 8 : 4} fill={ink} />
    </>}
    <path d="m155 125 -3 12 8 0" stroke={ink} strokeWidth="2" fill="none" />
    <path d={mouth} stroke={ink} strokeWidth="3" fill={mood === 3 ? ink : "none"} strokeLinecap="round" />
    <path d="M120 189 151 213 202 189 207 206 155 237 113 209Z" fill="var(--direction-art-scarf)" />
    <path d="m184 220 55 39 -13 19 -63 -42Z" fill="var(--direction-art-hand)" stroke={ink} strokeWidth="2" />
    <g transform="rotate(-14 266 210)"><rect x="225" y="174" width="88" height="60" rx="4" fill="var(--direction-art-paper)" stroke={ink} strokeWidth="2" /><path d="m226 175 43 31 43 -31" fill="none" stroke={ink} strokeWidth="2" /><path d="m227 233 25 -23m60 23-25-23" fill="none" stroke={ink} strokeWidth="1.5" /></g>
    {mood === 1 && <path d="M182 134q-6 14 0 14q6 0 0-14" fill="var(--direction-art-tear)" />}
  </svg>;
}
