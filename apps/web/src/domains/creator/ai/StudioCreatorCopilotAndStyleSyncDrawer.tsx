import { ChevronDown, Cpu, Palette, ShieldCheck, Wand2 } from "lucide-react";
import { useState } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import type { SyntheticStylePresetId } from "../auto-style-dna-pipeline/auto-style-dna-color-extract";
import type { DialogueSpeechToneKind, DialogueToneAuditReport } from "./studio-artist-style-dna";
import {
  runCreatorHabitAndStrokeCopilot,
  runDialogueSpeechToneCheck,
  runEpisodeConditionalMacro,
  runStyleDnaDriftAndHarmonize,
  type CopilotHabitAndStrokeSnapshot,
  type EpisodeMacroExecutionBridgeResult,
  type StudioPageCopilotInput,
  type StyleDnaSyncBridgeSnapshot,
} from "./studio-ai-proactive-copilot-bridge";

export interface StudioCreatorCopilotAndStyleSyncDrawerProps {
  readonly activePage: StudioPageCopilotInput;
  readonly currentBrushId?: string;
  readonly onSelectColorHex?: (hex: string) => void;
  readonly onSavePaletteSwatches?: (name: string, colors: readonly { hex: string; role: string }[]) => void;
  readonly onSwitchBrushMode?: (brushId: string) => void;
  readonly className?: string;
}

const TONE_OPTIONS: readonly { readonly id: DialogueSpeechToneKind | "auto"; readonly ko: string; readonly en: string }[] = [
  { id: "auto", ko: "자동 감지", en: "Auto" },
  { id: "informal", ko: "반말", en: "Casual" },
  { id: "polite", ko: "존댓말", en: "Polite" },
  { id: "historical", ko: "사극", en: "Historical" },
  { id: "action", ko: "액션", en: "Action" },
];

export function StudioCreatorCopilotAndStyleSyncDrawer({
  activePage,
  currentBrushId = "pen",
  onSelectColorHex,
  onSavePaletteSwatches,
  onSwitchBrushMode,
  className,
}: StudioCreatorCopilotAndStyleSyncDrawerProps) {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState("");
  const [habitSnapshot, setHabitSnapshot] = useState<CopilotHabitAndStrokeSnapshot | null>(null);
  const [stylePreset, setStylePreset] = useState<SyntheticStylePresetId>("cool-noir-atelier");
  const [styleReport, setStyleReport] = useState<StyleDnaSyncBridgeSnapshot | null>(null);
  const [toneTarget, setToneTarget] = useState<DialogueSpeechToneKind | "auto">("auto");
  const [toneDraft, setToneDraft] = useState("");
  const [toneReport, setToneReport] = useState<DialogueToneAuditReport | null>(null);
  const [blurOnlyOn3dCuts, setBlurOnlyOn3dCuts] = useState(true);
  const [excludeSilentCutsForTone, setExcludeSilentCutsForTone] = useState(true);
  const [macroReport, setMacroReport] = useState<EpisodeMacroExecutionBridgeResult | null>(null);

  async function runTask(task: string, fn: () => Promise<void>) {
    setBusyTask(task);
    try {
      await fn();
    } catch (error) {
      const detail = error instanceof Error && error.message.trim() ? error.message.trim() : null;
      setStatusNote(
        ko
          ? detail
            ? `온디바이스 보조 작업 중 오류가 발생했어요: ${detail}`
            : "온디바이스 보조 작업을 완료하지 못했어요. 입력과 캔버스 상태를 확인해 주세요."
          : detail
            ? `Local copilot task failed: ${detail}`
            : "Could not complete the local copilot task.",
      );
    } finally {
      setBusyTask(null);
    }
  }

  return (
    <details data-studio-copilot-style-drawer="true" className={cn("mt-3 rounded-xl border border-line bg-panel/80", className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-fg transition-colors hover:bg-raised [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2 [word-break:keep-all]">
          <Cpu size={15} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{ko ? "화풍 동기화 · 작가 습관 · 대사 어투 · 매크로" : "Style Sync, Artist Habits, Tone & Macro"}</span>
        </span>
        <ChevronDown size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
      </summary>

      <div className="space-y-3 border-t border-line p-3">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button" data-copilot-action="analyze-habits" disabled={busyTask === "habits"}
            onClick={() => void runTask("habits", async () => {
              const next = await runCreatorHabitAndStrokeCopilot({ pages: [activePage], currentBrushId });
              setHabitSnapshot(next);
              setStatusNote(ko ? "온디바이스 습관·손떨림 진단을 완료했어요." : "Completed local habit and stroke stability analysis.");
            })}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-fg transition-colors hover:bg-raised [word-break:keep-all]"
          >
            <Palette size={14} aria-hidden="true" />
            <span>{ko ? "습관·손떨림 진단" : "Habits & Tremor"}</span>
          </button>
          <button
            type="button" data-copilot-action="sync-style-dna" disabled={busyTask === "style"}
            onClick={() => void runTask("style", async () => {
              const next = await runStyleDnaDriftAndHarmonize({ preset: stylePreset });
              setStyleReport(next);
              setStatusNote(ko ? next.summaryKo : next.summaryEn);
            })}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-fg transition-colors hover:bg-raised [word-break:keep-all]"
          >
            <Wand2 size={14} aria-hidden="true" />
            <span>{ko ? "화풍 ΔE 동기화" : "Style ΔE Sync"}</span>
          </button>
          <button
            type="button" data-copilot-action="audit-dialogue-tone" disabled={busyTask === "tone"}
            onClick={() => void runTask("tone", async () => {
              const next = await runDialogueSpeechToneCheck({ pages: [activePage], manualLines: toneDraft, preferredTone: toneTarget });
              setToneReport(next);
              setStatusNote(ko ? next.summaryKo : next.summaryEn);
            })}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-fg transition-colors hover:bg-raised [word-break:keep-all]"
          >
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{ko ? "대사 어투 검사" : "Check Tone"}</span>
          </button>
          <button
            type="button" data-copilot-action="run-batch-macro" disabled={busyTask === "macro"}
            onClick={() => void runTask("macro", async () => {
              const next = await runEpisodeConditionalMacro({ blurOnlyOn3dCuts, excludeSilentCutsForTone, totalCuts: 24 });
              setMacroReport(next);
              setStatusNote(ko ? next.summaryKo : next.summaryEn);
            })}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-fg transition-colors hover:bg-raised [word-break:keep-all]"
          >
            <Cpu size={14} aria-hidden="true" />
            <span>{ko ? "조건부 회차 매크로" : "Run Batch Macro"}</span>
          </button>
        </div>

        {statusNote ? (
          <p data-copilot-status-note="true" className="rounded-lg bg-raised px-2.5 py-1.5 text-xs text-fg-2 [word-break:keep-all]">
            {statusNote}
          </p>
        ) : null}

        {habitSnapshot ? (
          <div data-copilot-habits-panel="true" className="space-y-2 rounded-lg border border-line bg-canvas/80 p-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-fg">{ko ? "OKLCH 시그니처 팔레트 (5색)" : "OKLCH Signature Palette"}</span>
              {onSavePaletteSwatches ? (
                <button
                  type="button" data-copilot-save-palette="true"
                  onClick={() => onSavePaletteSwatches(
                    ko ? "작가 시그니처 OKLCH" : "Artist Signature OKLCH",
                    habitSnapshot.swatches.map((s) => ({ hex: s.hex, role: ko ? s.labelKo : s.labelEn })),
                  )}
                  className="inline-flex min-h-11 items-center rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent"
                >
                  {ko ? "라이브러리 저장" : "Save Palette"}
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {habitSnapshot.swatches.map((swatch) => (
                <button
                  key={swatch.id} type="button" onClick={() => onSelectColorHex?.(swatch.hex)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1 text-xs tabular-nums text-fg-2"
                >
                  <span className="h-3.5 w-3.5 rounded-full border border-line" style={{ backgroundColor: swatch.hex }} aria-hidden="true" />
                  <span>{ko ? swatch.labelKo : swatch.labelEn}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-xs text-fg-2 [word-break:keep-all]">
              <span className="tabular-nums">
                {ko
                  ? `권장 보정 레벨 ${habitSnapshot.jitter.recommendedStabilizationLevel} (${habitSnapshot.jitter.recommendedStabilizationWindowPx}px) · 필압 γ=${habitSnapshot.pressure.recommendedPressureGamma}`
                  : `Stabilizer Lv.${habitSnapshot.jitter.recommendedStabilizationLevel} (${habitSnapshot.jitter.recommendedStabilizationWindowPx}px) · Gamma ${habitSnapshot.pressure.recommendedPressureGamma}`}
              </span>
              {habitSnapshot.nextBrush ? (
                <button
                  type="button" data-copilot-switch-brush="true"
                  onClick={() => onSwitchBrushMode?.(habitSnapshot.nextBrush!.brushId)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg"
                >
                  {ko ? `다음 브러시: ${habitSnapshot.nextBrush.labelKo}` : `Next Brush: ${habitSnapshot.nextBrush.labelEn}`}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="rounded-lg border border-line bg-canvas/80 p-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-fg">{ko ? "화풍 DNA · 대사 어투 · 매크로 설정" : "Style DNA, Tone & Macro Controls"}</span>
            <div className="flex flex-wrap gap-1.5">
              {(["cool-noir-atelier", "sunset-romance-pastel"] as const).map((preset) => (
                <button
                  key={preset} type="button" onClick={() => setStylePreset(preset)}
                  className={cn("min-h-11 rounded-lg border px-2 py-1 text-xs", stylePreset === preset ? "border-accent bg-accent/10 text-fg" : "border-line bg-panel text-fg-2")}
                >
                  {preset === "cool-noir-atelier" ? (ko ? "쿨 누아르" : "Cool Noir") : ko ? "선셋 파스텔" : "Sunset Pastel"}
                </button>
              ))}
            </div>
          </div>
          {styleReport ? <p data-copilot-style-report="true" className="mt-2 tabular-nums text-fg-2">{ko ? styleReport.summaryKo : styleReport.summaryEn}</p> : null}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {TONE_OPTIONS.map((opt) => (
              <button
                key={opt.id} type="button" data-tone-option={opt.id} aria-pressed={toneTarget === opt.id}
                onClick={() => setToneTarget(opt.id)}
                className={cn("min-h-11 rounded-lg border px-2.5 py-1 text-xs", toneTarget === opt.id ? "border-accent bg-accent/10 text-fg font-semibold" : "border-line bg-panel text-fg-2")}
              >
                {ko ? opt.ko : opt.en}
              </button>
            ))}
          </div>
          <textarea
            value={toneDraft} onChange={(e) => setToneDraft(e.target.value)} rows={2}
            aria-label={ko ? "대사 어투 검사 입력" : "Dialogue tone audit lines"}
            placeholder={ko ? "줄바꿈으로 대사를 적거나 비워두면 캔버스 대사/샘플을 검사합니다" : "Enter dialogue lines or leave blank to inspect canvas text"}
            className="mt-2 w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-fg placeholder:text-fg-3"
          />
          {toneReport ? (
            <div data-copilot-tone-report="true" className="mt-2 space-y-1 text-fg-2 [word-break:keep-all]">
              <p className="font-medium text-fg tabular-nums">{ko ? toneReport.summaryKo : toneReport.summaryEn}</p>
              {toneReport.cuts.filter((c) => !c.consistent).map((c) => (
                <p key={c.cutId} className="text-warn">#{c.cutIndex}: {ko ? c.suggestionKo : c.suggestionEn}</p>
              ))}
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-fg-2">
            <label className="inline-flex min-h-11 items-center gap-1.5">
              <input type="checkbox" checked={blurOnlyOn3dCuts} onChange={(e) => setBlurOnlyOn3dCuts(e.target.checked)} />
              <span>{ko ? "3D 컷만 배경 블러" : "Blur 3D cuts only"}</span>
            </label>
            <label className="inline-flex min-h-11 items-center gap-1.5">
              <input type="checkbox" checked={excludeSilentCutsForTone} onChange={(e) => setExcludeSilentCutsForTone(e.target.checked)} />
              <span>{ko ? "무음 컷 톤 제외" : "Skip silent cuts"}</span>
            </label>
          </div>
          {macroReport ? <p data-copilot-macro-report="true" className="mt-1 tabular-nums text-fg">{ko ? macroReport.summaryKo : macroReport.summaryEn}</p> : null}
        </div>
      </div>
    </details>
  );
}
