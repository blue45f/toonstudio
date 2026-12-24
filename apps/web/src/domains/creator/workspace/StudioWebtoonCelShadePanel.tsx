/**
 * StudioWebtoonCelShadePanel.tsx
 *
 * Professional Webtoon Cel-Shading & Skin Tone Harmony Panel.
 * Benchmarks: Naver Webtoon AI Painter, Clip Studio Paint color sets, and Korean webtoon coloring studios.
 * - Algorithmic 6-step Comic Hue-Shift Shadow: Prevents dirty muddy gray shadows by rotating hue toward cool indigo.
 * - 5 Archetypal Character Skin Tone presets with highlight, base, and 1st/2nd cel shadows.
 */

import { Check, Palette } from "lucide-react";
import { useState } from "react";

import {
  generateWebtoonCelShading,
  type WebtoonCelShadeResult,
} from "../studio-color-harmony-engine";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioWebtoonCelShadePanelProps {
  readonly value: string;
  readonly onSelectColor: (hex: string) => void;
  readonly onSaveAsPalette?: (name: string, colors: string[]) => void;
  /** An asynchronous persistence host owns its success/failure feedback. */
  readonly saveFeedbackExternally?: boolean;
}

interface SkinPreset {
  readonly id: string;
  readonly name: readonly [ko: string, en: string];
  readonly role: readonly [ko: string, en: string];
  readonly colors: readonly string[];
}

const WEBTOON_CHARACTER_SKIN_PRESETS: readonly SkinPreset[] = [
  {
    id: "warm-fair",
    name: ["웜톤 주인공 (표준)", "Warm lead (standard)"],
    role: ["화사한 살구빛 피부", "Bright apricot skin"],
    colors: ["#fffbf5", "#ffedd5", "#fbcfe8", "#e0b0d5", "#fb7185"],
  },
  {
    id: "cool-pale",
    name: ["쿨톤 창백 (로판 남주)", "Cool and pale (romance fantasy hero)"],
    role: ["북부대공·뱀파이어", "Northern duke, vampire"],
    colors: ["#f8fafc", "#f1f5f9", "#cbd5e1", "#94a3b8", "#f472b6"],
  },
  {
    id: "blush-peach",
    name: ["생기 피치 (히로인)", "Lively peach (heroine)"],
    role: ["청순 복숭아빛 홍조", "Fresh peach blush"],
    colors: ["#fff1f2", "#ffe4e6", "#fecdd3", "#fda4af", "#f43f5e"],
  },
  {
    id: "sun-tan",
    name: ["구릿빛 태닝 (액션)", "Bronze tan (action)"],
    role: ["건강미 액션·스포츠", "Healthy action and sports look"],
    colors: ["#fed7aa", "#f97316", "#c2410c", "#7c2d12", "#ea580c"],
  },
  {
    id: "dark-rich",
    name: ["다크 엘프 (판타지)", "Dark elf (fantasy)"],
    role: ["윤기 있는 깊은 갈색톤", "Deep, glossy brown"],
    colors: ["#a8a29e", "#78716c", "#44403c", "#1c1917", "#991b1b"],
  },
];

export function StudioWebtoonCelShadePanel({
  value,
  onSelectColor,
  onSaveAsPalette,
  saveFeedbackExternally = false,
}: StudioWebtoonCelShadePanelProps) {
  const bt = useBilingual("studio.webtoonShading");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [subTab, setSubTab] = useState<"hue-shift" | "skin-tones">("hue-shift");
  const [savedBadge, setSavedBadge] = useState<string | null>(null);

  const celShades: WebtoonCelShadeResult = generateWebtoonCelShading(value);

  const celShadeSteps = [
    { label: bt("하이라이트", "Highlight"), hex: celShades.highlight, desc: "따뜻한 광원 (-12°)", badge: bt("난색광", "Warm") },
    { label: bt("밑색 (현재)", "Flat (now)"), hex: celShades.base, desc: "기본 지정색", badge: bt("기준", "Base") },
    { label: bt("1차 음영", "Shadow 1"), hex: celShades.celShadow1, desc: "쿨톤 쉬프트 (+25°)", badge: bt("쿨인디고", "Cool indigo") },
    { label: bt("2차 딥음영", "Deep shadow 2"), hex: celShades.celShadow2, desc: "깊은 음영 (+42°)", badge: bt("딥섀도", "Deep") },
    { label: bt("생기 틴트", "Blush tint"), hex: celShades.blushTint, desc: "홍조·틴트", badge: bt("생기", "Blush") },
    { label: bt("가장자리 역광 (림라이트)", "Rim light"), hex: celShades.rimLight, desc: "외곽 역광", badge: bt("역광 강조", "Backlight") },
  ];

  const handleSaveShadePalette = () => {
    const name = say("만화 음영 세트 ({color})", "Webtoon shading ({color})", { color: value });
    const colors = celShadeSteps.map((s) => s.hex);
    onSaveAsPalette?.(name, colors);
    if (saveFeedbackExternally) return;
    setSavedBadge("음영 세트 저장됨!");
    setTimeout(() => setSavedBadge(null), 1800);
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Subtab Toggle */}
      <div
        role="tablist"
        aria-label={bt("웹툰 채색 모드", "Webtoon coloring")}
        className="flex rounded-xl border border-line/70 bg-raised p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "hue-shift"}
          aria-label={bt("쿨톤 음영 자동 생성기", "Cool shadow maker")}
          onClick={() => setSubTab("hue-shift")}
          className={`flex-1 rounded-lg py-1 text-xs font-medium transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none ${
            subTab === "hue-shift"
              ? "bg-card text-accent font-semibold shadow-sm border border-accent/40"
              : "text-fg-3 hover:text-fg"
          }`}
        >
          {bt("쿨톤 음영 생성기", "Cool shadow maker")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "skin-tones"}
          aria-label={bt("인물 피부톤 프리셋", "Skin tone presets")}
          onClick={() => setSubTab("skin-tones")}
          className={`flex-1 rounded-lg py-1 text-xs font-medium transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none ${
            subTab === "skin-tones"
              ? "bg-card text-accent font-semibold shadow-sm border border-accent/40"
              : "text-fg-3 hover:text-fg"
          }`}
        >
          {bt("인물 피부톤 프리셋", "Skin tone presets")}
        </button>
      </div>

      {subTab === "hue-shift" ? (
        <div className="flex flex-col gap-2">
          {/* Continuous Tone Ribbon preview */}
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-medium text-fg-2">
              {bt("맑은 음영 색상환 회전 (탁한 회색 방지)", "Clear shadows by shifting the hue, with no muddy gray")}
            </span>
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-mono font-bold text-accent">
              Anti-Muddy
            </span>
          </div>

          <div className="relative overflow-hidden rounded-lg border border-line/60 p-1 bg-raised/40">
            <div
              className="h-2 w-full rounded-md shadow-inner"
              style={{
                background: `linear-gradient(to right, ${celShades.highlight}, ${celShades.base}, ${celShades.celShadow1}, ${celShades.celShadow2}, ${celShades.blushTint}, ${celShades.rimLight})`,
              }}
            />
          </div>

          <div
            className="grid grid-cols-3 gap-1.5"
            role="radiogroup"
            aria-label={bt("웹툰 음영 단계 목록", "Shading steps")}
          >
            {celShadeSteps.map((step) => {
              const isSelected = step.hex.toLowerCase() === value.toLowerCase();
              return (
                <button
                  key={step.label}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={say("{step} {hex} 선택", "{step} {hex}", { step: step.label, hex: step.hex })}
                  onClick={() => onSelectColor(step.hex)}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none duration-150 hover:-translate-y-0.5 active:scale-95 ${
                    isSelected
                      ? "border-accent bg-accent-soft/35 ring-1 ring-accent shadow-sm"
                      : "border-line/70 bg-card/60 hover:bg-card hover:border-line-strong"
                  }`}
                >
                  <div className="flex items-center justify-between w-full px-0.5">
                    <span className="text-xs font-semibold text-fg-2">{step.label}</span>
                    <span className="text-xs font-mono text-fg-3">{step.badge}</span>
                  </div>

                  <div
                    className="relative size-8 rounded-lg border border-on-scrim/20 shadow-inner"
                    style={{ backgroundColor: step.hex }}
                  >
                    {isSelected && (
                      <span className="absolute inset-0 flex items-center justify-center">
                        <Check className="size-3.5 text-on-scrim drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" />
                      </span>
                    )}
                  </div>

                  <span className="font-mono text-xs font-medium text-fg-2">{step.hex}</span>
                </button>
              );
            })}
          </div>

          {onSaveAsPalette && (
            <button
              type="button"
              aria-label={bt("이 음영 세트를 내 팔레트로 저장", "Save this shading to my palettes")}
              onClick={handleSaveShadePalette}
              className="mt-1 flex items-center justify-center gap-1.5 rounded-xl border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none hover:bg-accent/20 hover:border-accent/60 active:scale-[0.98] shadow-sm"
            >
              <Palette className="size-3" aria-hidden />
              {savedBadge ? bt("음영 세트를 저장했어요!", "Saved the shading!") : bt("이 음영 세트를 내 팔레트로 저장", "Save this shading to my palettes")}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-fg-3 px-0.5">
            {bt("웹툰 연재 스튜디오에서 검증된 캐릭터 피부 톤 다섯 가지예요.", "Five character skin tones proven in webtoon studios.")}
          </p>
          <div className="space-y-1.5">
            {WEBTOON_CHARACTER_SKIN_PRESETS.map((preset) => ({ ...preset, name: bt(preset.name[0], preset.name[1]), role: bt(preset.role[0], preset.role[1]) })).map((preset) => (
              <div
                key={preset.id}
                className="flex flex-col gap-1.5 rounded-xl border border-line/80 bg-card/60 p-2 transition-colors hover:border-line-strong hover:bg-card"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-fg">{preset.name}</span>
                  <span className="rounded bg-raised px-1.5 py-0.5 text-xs text-fg-3">{preset.role}</span>
                </div>
                <div
                  className="flex items-center gap-1.5"
                  role="radiogroup"
                  aria-label={say("{name} 피부톤 색상", "{name} skin colors", { name: preset.name })}
                >
                  {preset.colors.map((hex, i) => {
                    const isSelected = hex.toLowerCase() === value.toLowerCase();
                    const stageNames = [bt("하이라이트", "Highlight"), bt("베이스", "Base"), bt("1차 음영", "Shadow 1"), bt("2차 음영", "Shadow 2"), bt("틴트", "Tint")];
                    return (
                      <button
                        key={`${hex}-${i}`}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        aria-label={say("{name} {stage} {hex} 선택", "{name}, {stage} {hex}", { name: preset.name, stage: stageNames[i] ?? "", hex })}
                        onClick={() => onSelectColor(hex)}
                        className={`flex-1 h-7 rounded-lg border border-on-scrim/20 shadow-sm transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none hover:scale-105 active:scale-95 ${
                          isSelected ? "ring-2 ring-accent ring-offset-1 ring-offset-panel" : ""
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
