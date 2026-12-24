import { StudioColorChannelInput } from "../color/StudioColorChannelInput";
import { useState } from "react";

import {
  cmykToRgb,
  hexToHsl,
  hexToRgb,
  hslToHex,
  rgbToCmyk,
  rgbToHex,
} from "../studio-color-harmony-engine";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type ColorMode = "hsl" | "cmyk";

const CHANNELS = {
  hsl: [
    { name: ["색상 H", "Hue H"], max: 360 },
    { name: ["채도 S", "Saturation S"], max: 100 },
    { name: ["밝기 L", "Lightness L"], max: 100 },
  ],
  cmyk: [
    { name: ["시안 C", "Cyan C"], max: 100 },
    { name: ["마젠타 M", "Magenta M"], max: 100 },
    { name: ["노랑 Y", "Yellow Y"], max: 100 },
    { name: ["검정 K", "Black K"], max: 100 },
  ],
} as const;

function channelsFromHex(mode: ColorMode, hex: string): number[] {
  if (mode === "hsl") {
    const { h, s, l } = hexToHsl(hex);
    return [h, s, l];
  }
  const rgb = hexToRgb(hex);
  const { c, m, y, k } = rgbToCmyk(rgb.r, rgb.g, rgb.b);
  return [c, m, y, k];
}

function channelsToHex(mode: ColorMode, channels: readonly number[]): string {
  if (mode === "hsl") return hslToHex(channels[0]!, channels[1]!, channels[2]!);
  const rgb = cmykToRgb(channels[0]!, channels[1]!, channels[2]!, channels[3]!);
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

/** Keep the chosen hue/ink separation while the parent echoes the edited RGB color. */
export function StudioHslCmykSliders({ mode, value, onChange }: {
  readonly mode: ColorMode;
  readonly value: string;
  readonly onChange: (hex: string) => void;
}) {
  const bt = useBilingual("studio.colorSliders");
  const rgb = hexToRgb(value);
  const normalized = rgbToHex(rgb.r, rgb.g, rgb.b);
  const [draft, setDraft] = useState(() => ({
    hex: normalized, mode, channels: channelsFromHex(mode, normalized),
  }));
  const current = draft.hex === normalized && draft.mode === mode
    ? draft
    : { hex: normalized, mode, channels: channelsFromHex(mode, normalized) };
  // Reset on an external picker/history change; do not revive an old separation later.
  if (current !== draft) setDraft(current);

  const changeChannel = (index: number, value: number) => {
    if (!Number.isFinite(value)) return;
    const channels = [...current.channels];
    channels[index] = Math.max(0, Math.min(CHANNELS[mode][index]!.max, value));
    const hex = channelsToHex(mode, channels);
    setDraft({ hex, mode, channels });
    onChange(hex);
  };

  return (
    <div className="space-y-2.5">
      {mode === "hsl" && (
        <p className="text-xs text-fg-3 [word-break:keep-all]">{bt("HSL: L 50%에서 가장 선명하고, 100%면 항상 흰색이에요.", "HSL: colors are most vivid at 50% L, and 100% is always white.")}</p>
      )}
      {mode === "cmyk" && (
        <p className="text-xs text-fg-3 [word-break:keep-all]">{bt("장치 CMYK 근삿값이에요. 고른 색은 RGB로 저장되고, 인쇄용 ICC 프로필은 적용되지 않아요.", "These CMYK values are estimates. The color is saved as RGB, with no print ICC profile.")}</p>
      )}
      {CHANNELS[mode].map(({ name: [ko, en], max }, index) => {
        const label = `${mode.toUpperCase()} ${bt(ko, en)}`;
        const gradient = Array.from({ length: 13 }, (_, stop) => {
          const channels = [...current.channels];
          channels[index] = max * stop / 12;
          return channelsToHex(mode, channels);
        }).join(", ");
        return (
          <div key={ko} className="flex min-w-0 items-center gap-2">
            <span className="w-5 shrink-0 text-center font-mono text-xs text-fg-2">{ko.at(-1)}</span>
            <input
              type="range" min={0} max={max} step={0.1}
              value={current.channels[index]} aria-label={label}
              onChange={(event) => changeChannel(index, event.currentTarget.valueAsNumber)}
              className="h-6 pointer-coarse:h-11 min-w-0 flex-1 cursor-pointer appearance-none rounded-full"
              style={{ backgroundImage: `linear-gradient(to right, ${gradient})`, backgroundSize: "100% 10px", backgroundPosition: "center", backgroundRepeat: "no-repeat" }}
            />
            <StudioColorChannelInput min={0} max={max} step={0.1}
              value={current.channels[index]!} label={formatI18nTemplate(bt("{channel} 수치 입력", "{channel} value"), { channel: label })}
              onChange={(next) => changeChannel(index, next)} />
          </div>
        );
      })}
    </div>
  );
}
