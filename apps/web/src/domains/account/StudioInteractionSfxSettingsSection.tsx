/**
 * StudioInteractionSfxSettingsSection.tsx — 시청각(Audio-Visual) 촉각 효과음 스튜디오 섹션.
 *
 * 기존 키(ts_fx_sfx_enabled·ts_fx_volume·ts_fx_bgm_*)는 core fx 엔진이
 * 소유하고, 신규 카테고리 키(ts_fx_interaction JSON, 기본 볼륨 0.25)는
 * 이 섹션이 읽고 쓴다. 카테고리 볼륨은 인터랙션 효과음 재생 계층이
 * playSfx 호출별 볼륨으로 적용한다. visual 토글은 소리가 아니라 시각
 * 효과 토글이라 별도로 표기한다.
 */

import { CheckCircle2, Eye, Hand, MousePointerClick, PenTool, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { Switch } from "@/shared/components/ui/switch";
import {
  playSfx,
  resumeAudio,
  setMasterVolume,
  setSfxEnabled,
  type SfxName,
  useAudioState,
} from "@/shared/fx";
import { cn } from "@/shared/lib/utils";

import {
  defaultInteractionSfxSettings,
  parseInteractionSfxSettings,
  serializeInteractionSfxSettings,
  STUDIO_INTERACTION_SFX_CATEGORY_KEY,
  type StudioInteractionSfxCategorySettings,
} from "@/domains/creator/public/studio-interaction-sfx-settings";

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function readCategorySettings(): StudioInteractionSfxCategorySettings {
  let stored: string | null;
  try {
    stored =
      typeof globalThis.localStorage !== "undefined"
        ? globalThis.localStorage.getItem(STUDIO_INTERACTION_SFX_CATEGORY_KEY)
        : null;
  } catch {
    stored = null;
  }
  return parseInteractionSfxSettings(stored, prefersReducedMotion());
}

const AUDITION_PADS: readonly {
  readonly id: SfxName;
  readonly labelKo: string;
  readonly toneKo: string;
  readonly icon: typeof MousePointerClick;
}[] = [
  { id: "tick", labelKo: "클릭 탭", toneKo: "나무·종이", icon: MousePointerClick },
  { id: "woosh", labelKo: "드로잉 결", toneKo: "벨벳 스윕", icon: PenTool },
  { id: "pop", labelKo: "드래그 스냅", toneKo: "마림바 팝", icon: Hand },
  { id: "confirm", labelKo: "완료 안착", toneKo: "칼림바 화음", icon: CheckCircle2 },
];

function SegmentedLevelMeter({ value }: { readonly value: number }) {
  const activeSteps = Math.round(Math.max(0, Math.min(1, value)) * 10);
  return (
    <span aria-hidden="true" className="inline-flex items-end gap-0.5">
      {Array.from({ length: 10 }, (_, idx) => (
        <span
          key={idx}
          style={{ height: `${6 + idx * 1.1}px` }}
          className={cn(
            "w-1.5 rounded-full transition-colors duration-150",
            idx < activeSteps ? "bg-accent" : "bg-line",
          )}
        />
      ))}
    </span>
  );
}

export function StudioInteractionSfxSettingsSection() {
  const audio = useAudioState();
  const [category, setCategory] = useState<StudioInteractionSfxCategorySettings>(
    readCategorySettings,
  );
  const [pulseKey, setPulseKey] = useState(0);
  const [lastAuditionLabel, setLastAuditionLabel] = useState<string | null>(null);

  const updateCategory = (patch: Partial<StudioInteractionSfxCategorySettings>) => {
    const next = { ...category, ...patch };
    setCategory(next);
    try {
      if (typeof globalThis.localStorage !== "undefined") {
        globalThis.localStorage.setItem(
          STUDIO_INTERACTION_SFX_CATEGORY_KEY,
          serializeInteractionSfxSettings(next),
        );
      }
    } catch {
      // 저장 실패는 설정 UI를 막지 않는다.
    }
  };

  const resetCategory = () => {
    const next = defaultInteractionSfxSettings(prefersReducedMotion());
    setCategory(next);
    setPulseKey((prev) => prev + 1);
    try {
      if (typeof globalThis.localStorage !== "undefined") {
        globalThis.localStorage.setItem(
          STUDIO_INTERACTION_SFX_CATEGORY_KEY,
          serializeInteractionSfxSettings(next),
        );
      }
    } catch {
      // 무시한다.
    }
  };

  const triggerAudition = (recipe: SfxName, labelKo: string) => {
    if (!audio.sfxEnabled) {
      setSfxEnabled(true);
    }
    setPulseKey((prev) => prev + 1);
    setLastAuditionLabel(labelKo);
    void resumeAudio().catch(() => undefined);
    playSfx(recipe, Math.max(0.2, category.volume));
  };

  return (
    <section
      className="mb-6 rounded-2xl border border-line bg-panel/40 p-5 [word-break:keep-all]"
      aria-labelledby="interaction-sfx-heading"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent">
            {audio.sfxEnabled ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
          </span>
          <div>
            <h2 id="interaction-sfx-heading" className="text-base font-semibold text-fg">
              효과음 · 촉각 피드백
            </h2>
            <p className="text-xs text-fg-2">
              클릭·드로잉·드래그 사운드와 화면 파형 반응 (⌥S)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-line bg-card px-3 py-1.5">
          <AudioSpectrumMeter
            mode="sfx"
            size="default"
            bars={14}
            active={false}
            pulseKey={pulseKey}
          />
          <span className="text-xs font-semibold tabular-nums text-fg-2">
            {lastAuditionLabel ? `${lastAuditionLabel}` : audio.sfxEnabled ? `${Math.round(audio.volume * 100)}%` : "꺼짐"}
          </span>
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-fg">
          <span id="interaction-sfx-master-label">효과음 켜기 (마스터)</span>
          <Switch
            checked={audio.sfxEnabled}
            aria-labelledby="interaction-sfx-master-label"
            onCheckedChange={(enabled) => {
              setSfxEnabled(enabled);
              if (enabled) {
                setPulseKey((prev) => prev + 1);
                playSfx("toggle-on", 0.5);
              }
            }}
          />
        </div>

        {/* 1클릭 시청각 사운드 시연 패드 — 켜져 있지 않아도 누르면 즉시 소리와 파형을 확인 */}
        <div role="group" aria-label="촉각 사운드 바로 들어보기" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {AUDITION_PADS.map((pad) => {
            const Icon = pad.icon;
            const highlighted = lastAuditionLabel === pad.labelKo;
            return (
              <button
                key={pad.id}
                type="button"
                data-testid={`sfx-audition-pad-${pad.id}`}
                onClick={() => triggerAudition(pad.id, pad.labelKo)}
                className={cn(
                  "flex min-h-12 flex-col items-start justify-center gap-0.5 rounded-xl border px-3 py-2 text-left text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  highlighted
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised",
                )}
              >
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Icon size={14} aria-hidden="true" className="text-accent" />
                  <span>{pad.labelKo}</span>
                </span>
                <span className="text-xs text-fg-3">{pad.toneKo} 시연</span>
              </button>
            );
          })}
        </div>

        <fieldset
          disabled={!audio.sfxEnabled}
          className="space-y-4 disabled:opacity-50"
          aria-describedby={!audio.sfxEnabled ? "sfx-master-off-hint" : undefined}
        >
          {!audio.sfxEnabled ? (
            <p id="sfx-master-off-hint" className="text-xs text-fg-3">
              마스터를 켜거나 위 시연 패드를 누르면 볼륨과 종류를 조절해요.
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5 rounded-xl bg-card p-3 text-sm">
              <span className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2">
                <span>마스터 볼륨 — {Math.round(audio.volume * 100)}%</span>
                <SegmentedLevelMeter value={audio.volume} />
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audio.volume}
                onChange={(event) => {
                  setMasterVolume(Number(event.target.value));
                  setPulseKey((prev) => prev + 1);
                }}
                className="min-h-11 w-full cursor-pointer accent-[var(--color-accent)]"
              />
            </label>

            <label className="block space-y-1.5 rounded-xl bg-card p-3 text-sm">
              <span className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2">
                <span>인터랙션 볼륨 — {Math.round(category.volume * 100)}%</span>
                <SegmentedLevelMeter value={category.volume} />
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={category.volume}
                onChange={(event) => {
                  updateCategory({ volume: Number(event.target.value) });
                  setPulseKey((prev) => prev + 1);
                }}
                className="min-h-11 w-full cursor-pointer accent-[var(--color-accent)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div
              className={cn(
                "flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors",
                category.click ? "border-accent/40 bg-card text-fg" : "border-line bg-card/60 text-fg-2",
              )}
            >
              <span id="interaction-sfx-click-label" className="inline-flex items-center gap-1.5">
                <MousePointerClick size={14} className="text-accent" aria-hidden="true" />
                <span>클릭음</span>
              </span>
              <Switch
                checked={category.click}
                disabled={!audio.sfxEnabled}
                aria-labelledby="interaction-sfx-click-label"
                onCheckedChange={(checked) => updateCategory({ click: checked })}
              />
            </div>
            <div
              className={cn(
                "flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors",
                category.draw ? "border-accent/40 bg-card text-fg" : "border-line bg-card/60 text-fg-2",
              )}
            >
              <span id="interaction-sfx-draw-label" className="inline-flex items-center gap-1.5">
                <PenTool size={14} className="text-accent" aria-hidden="true" />
                <span>드로잉음</span>
              </span>
              <Switch
                checked={category.draw}
                disabled={!audio.sfxEnabled}
                aria-labelledby="interaction-sfx-draw-label"
                onCheckedChange={(checked) => updateCategory({ draw: checked })}
              />
            </div>
            <div
              className={cn(
                "flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors",
                category.drag ? "border-accent/40 bg-card text-fg" : "border-line bg-card/60 text-fg-2",
              )}
            >
              <span id="interaction-sfx-drag-label" className="inline-flex items-center gap-1.5">
                <Hand size={14} className="text-accent" aria-hidden="true" />
                <span>드래그음</span>
              </span>
              <Switch
                checked={category.drag}
                disabled={!audio.sfxEnabled}
                aria-labelledby="interaction-sfx-drag-label"
                onCheckedChange={(checked) => updateCategory({ drag: checked })}
              />
            </div>
            <div
              className={cn(
                "flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors",
                category.visual ? "border-accent/40 bg-card text-fg" : "border-line bg-card/60 text-fg-2",
              )}
            >
              <span id="interaction-sfx-visual-label" className="inline-flex items-center gap-1.5">
                <Eye size={14} className="text-accent" aria-hidden="true" />
                <span>시각 효과</span>
              </span>
              <Switch
                checked={category.visual}
                disabled={!audio.sfxEnabled}
                aria-labelledby="interaction-sfx-visual-label"
                onCheckedChange={(checked) => updateCategory({ visual: checked })}
              />
            </div>
          </div>

          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent"
            onClick={resetCategory}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>카테고리 기본값으로 되돌리기</span>
          </button>
        </fieldset>
      </div>
    </section>
  );
}
