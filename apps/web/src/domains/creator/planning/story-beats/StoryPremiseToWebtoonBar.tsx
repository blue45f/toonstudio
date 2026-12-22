/** 한 문장 아이디어의 AI 대본 초안을 요청한다. 후보 검토·적용 후 컷 이미지를 만든다. */
import { Clapperboard, Compass, Download, Flame } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  PLOTR_IDEA_QUICK_PRESETS,
  PLOTR_LIGHTING_MOOD_PRESETS,
  type PlotrIdeaQuickPreset,
} from "./story-beat-visual-cut-renderer";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditPremiseAntagonistMirrorFoil,
  exportAntagonistMirrorFoilJson,
  weaveAntagonistMirrorFoilIntoPremise,
} from "./story-premise-antagonist-mirror-foil-architect";
import {
  auditPremiseDramaticIronySubtext,
  exportDramaticIronySubtextJson,
  weaveDramaticIronySubtextIntoPremise,
} from "./story-premise-subtext-irony-hook-composer";
import {
  auditPremiseTickingClockStakes,
  exportTickingClockStakesJson,
  injectTickingClockStakesIntoPremise,
} from "./story-premise-ticking-clock-stakes-architect";
import {
  auditOneLinePremiseKishotenketsu,
  exportPremiseKishotenketsuBlueprintJson,
  sharpenOneLinePremiseWithTwist,
} from "./story-premise-kishotenketsu-hook-expander";
import {
  StoryMultimodalComposerBar,
  type AttachedReferenceImagePayload,
  type StoryMultimodalComposerBarProps,
} from "./StoryMultimodalComposerBar";

export interface PlotrIdeaToWebtoonBarProps {
  readonly initialIdea?: string;
  readonly cutCount: number;
  readonly busy?: boolean;
  readonly onGenerateFromIdea: (idea: string) => void;
  readonly onAttachManuscript?: StoryMultimodalComposerBarProps["onAttachManuscript"];
  readonly onAttachReferenceImage?: (payload: AttachedReferenceImagePayload, guard: () => boolean) => boolean | Promise<boolean>;
  readonly attachmentScope?: StoryMultimodalComposerBarProps["attachmentScope"];
  readonly captureAttachmentTarget?: StoryMultimodalComposerBarProps["captureAttachmentTarget"];
  readonly onVoiceTranscript?: (transcript: string) => void;
  readonly speechPreviewText?: string;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PlotrIdeaToWebtoonBar({
  initialIdea = "",
  cutCount,
  busy = false,
  onGenerateFromIdea,
  onAttachManuscript,
  onAttachReferenceImage,
  onVoiceTranscript,
  speechPreviewText = "",
  attachmentScope,
  captureAttachmentTarget,
}: PlotrIdeaToWebtoonBarProps) {
  const t = useBilingual("studio.storyScript.idea");
  const [ideaInput, setIdeaInput] = useState(initialIdea);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const kishotenketsu = useMemo(
    () => auditOneLinePremiseKishotenketsu(ideaInput),
    [ideaInput],
  );
  const mirrorFoil = useMemo(
    () => auditPremiseAntagonistMirrorFoil(ideaInput),
    [ideaInput],
  );
  const subtextIrony = useMemo(
    () => auditPremiseDramaticIronySubtext(ideaInput),
    [ideaInput],
  );
  const tickingClock = useMemo(
    () => auditPremiseTickingClockStakes(ideaInput),
    [ideaInput],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = ideaInput.trim();
    if (!clean || busy) return;
    setActivePresetId(null);
    onGenerateFromIdea(clean);
  };

  const handleSelectPreset = (preset: PlotrIdeaQuickPreset) => {
    if (busy) return;
    setIdeaInput(preset.idea);
    setActivePresetId(preset.id);
    onGenerateFromIdea(preset.idea);
  };

  return (
    <section
      aria-label={t("한 문장 아이디어로 4컷 대본 초안 만들기", "Draft a four-panel script from an idea")}
      data-testid="plotr-idea-to-webtoon-bar"
      className="plotr-idea-hero space-y-3 rounded-2xl p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-bold tracking-tight text-fg">
            <Clapperboard className="size-4 text-accent" aria-hidden="true" />
            <span>{t("한 문장 아이디어 → 4컷 대본 초안", "One idea → four-panel script draft")}</span>
          </h3>
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {t("AI가 만든 대본을 검토해 적용한 뒤, 컷 이미지와 말풍선을 제작하세요.", "Review and apply the AI script, then create panel images and speech bubbles.")}
          </p>
        </div>
        <span className="rounded-full border border-line bg-card/80 px-2.5 py-1 text-xs font-semibold text-fg-2 tabular-nums">
          현재 {cutCount}컷 구성
        </span>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="plotr-one-line-idea-input">
          한 문장 웹툰 아이디어 입력
        </label>
        <input
          id="plotr-one-line-idea-input"
          type="text"
          data-testid="plotr-idea-input"
          value={ideaInput}
          onChange={(e) => {
            setIdeaInput(e.target.value);
            if (activePresetId) setActivePresetId(null);
          }}
          placeholder="예: 비 오는 옥상에서 옛 연인과 다시 마주쳤다"
          className="min-h-11 flex-1 rounded-xl border border-line bg-card px-3.5 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <button
          type="submit"
          data-testid="plotr-idea-generate-btn"
          disabled={busy || !ideaInput.trim()}
          aria-busy={busy}
          title={!ideaInput.trim() ? "장면 아이디어 한 문장을 입력해 주세요" : undefined}
          className={`${BTN} plotr-spectrum-cta shrink-0 rounded-xl px-4 disabled:opacity-40`}
        >
          <Compass className="size-3.5" aria-hidden="true" />
          <span>{busy ? t("대본 초안 작성 중", "Writing a script draft") : t("4컷 대본 초안 만들기", "Draft four panels")}</span>
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-line bg-card/80 px-2.5 py-1.5 text-xs [word-break:keep-all]">
        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <span data-testid="plotr-kishotenketsu-badge" className="font-semibold text-fg-2">
            {kishotenketsu.summaryKo}
          </span>
          <span data-testid="plotr-mirror-foil-badge" className="font-semibold text-fg-2">
            {mirrorFoil.summaryKo}
          </span>
          <span data-testid="plotr-subtext-irony-badge" className="font-semibold text-fg-2">
            {subtextIrony.summaryKo}
          </span>
          <span data-testid="plotr-ticking-clock-badge" className="font-semibold text-fg-2">
            {tickingClock.summaryKo}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="plotr-inject-ticking-clock-btn"
            disabled={busy}
            onClick={() => {
              const injected = injectTickingClockStakesIntoPremise(ideaInput);
              setIdeaInput(injected.escalatedPremise);
              if (activePresetId) setActivePresetId(null);
            }}
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
          >
            <Flame className="size-3.5 text-accent" aria-hidden="true" />
            <span>시한·상실 대가 보강</span>
          </button>
          <button
            type="button"
            data-testid="plotr-export-ticking-clock-json-btn"
            disabled={!ideaInput.trim()}
            onClick={() =>
              triggerStoryTextDownload(
                "premise-ticking-clock.stakes-blueprint.json",
                exportTickingClockStakesJson(ideaInput),
                "application/json;charset=utf-8",
              )
            }
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>시한·대가표(.json)</span>
          </button>
          <button
            type="button"
            data-testid="plotr-sharpen-kishotenketsu-btn"
            disabled={busy}
            onClick={() => {
              const sharpened = sharpenOneLinePremiseWithTwist(ideaInput);
              setIdeaInput(sharpened.sharpenedIdea);
              if (activePresetId) setActivePresetId(null);
            }}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <Flame className="size-3.5" aria-hidden="true" />
            <span>기승전결 반전 보강</span>
          </button>
          <button
            type="button"
            data-testid="plotr-weave-mirror-foil-btn"
            disabled={busy}
            onClick={() => {
              const woven = weaveAntagonistMirrorFoilIntoPremise(ideaInput);
              setIdeaInput(woven.enrichedPremise);
              if (activePresetId) setActivePresetId(null);
            }}
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
          >
            <Flame className="size-3.5 text-accent" aria-hidden="true" />
            <span>대립자 거울 대칭 보강</span>
          </button>
          <button
            type="button"
            data-testid="plotr-weave-subtext-irony-btn"
            disabled={busy}
            onClick={() => {
              const woven = weaveDramaticIronySubtextIntoPremise(ideaInput);
              setIdeaInput(woven.enrichedPremise);
              if (activePresetId) setActivePresetId(null);
            }}
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
          >
            <Flame className="size-3.5 text-accent" aria-hidden="true" />
            <span>언행불일치·아이러니 보강</span>
          </button>
          <button
            type="button"
            data-testid="plotr-export-kishotenketsu-json-btn"
            disabled={!ideaInput.trim()}
            onClick={() =>
              triggerStoryTextDownload(
                "premise-4cut-seed.kishotenketsu.json",
                exportPremiseKishotenketsuBlueprintJson(ideaInput),
                "application/json;charset=utf-8",
              )
            }
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>4컷 시드(.json)</span>
          </button>
          <button
            type="button"
            data-testid="plotr-export-mirror-foil-json-btn"
            disabled={!ideaInput.trim()}
            onClick={() =>
              triggerStoryTextDownload(
                "premise-antagonist-mirror.foil-matrix.json",
                exportAntagonistMirrorFoilJson(ideaInput),
                "application/json;charset=utf-8",
              )
            }
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>거울 대칭표(.json)</span>
          </button>
          <button
            type="button"
            data-testid="plotr-export-subtext-irony-json-btn"
            disabled={!ideaInput.trim()}
            onClick={() =>
              triggerStoryTextDownload(
                "premise-dramatic-irony.subtext-seed.json",
                exportDramaticIronySubtextJson(ideaInput),
                "application/json;charset=utf-8",
              )
            }
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>서브텍스트 시드(.json)</span>
          </button>
        </div>
      </div>

      <StoryMultimodalComposerBar
        onAttachManuscript={(text, fileName, guard) => onAttachManuscript?.(text, fileName, guard) ?? false}
        onAttachReferenceImage={(payload, guard) => onAttachReferenceImage?.(payload, guard) ?? false}
        attachmentScope={attachmentScope}
        captureAttachmentTarget={captureAttachmentTarget}
        onVoiceTranscript={(transcript) => {
          setIdeaInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
          onVoiceTranscript?.(transcript);
        }}
        speechPreviewText={speechPreviewText || ideaInput}
      />

      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-fg-3">
          {t("아이디어 예시로 대본 초안 요청", "Request a draft from an example idea")}
        </p>
        <div
          role="group"
          aria-label="빠른 아이디어 예시 4종"
          className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4"
        >
          {PLOTR_IDEA_QUICK_PRESETS.map((preset) => {
            const mood = PLOTR_LIGHTING_MOOD_PRESETS[preset.moodId];
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`plotr-idea-preset-${preset.id}`}
                data-active={isSelected ? "true" : "false"}
                aria-pressed={isSelected}
                disabled={busy}
                style={{ ["--mood-accent" as string]: mood.accentOklch }}
                onClick={() => handleSelectPreset(preset)}
                className="plotr-idea-chip plotr-btn-tactile flex min-h-11 flex-col items-start gap-0.5 rounded-xl px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="flex w-full items-center justify-between gap-1.5 text-xs font-bold text-fg">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: mood.accentOklch }}
                    />
                    <span>{preset.labelKo}</span>
                  </span>
                  <span className="text-xs font-medium text-fg-3">
                    {mood.labelKo}
                  </span>
                </span>
                <span className="line-clamp-1 text-xs text-fg-2 [word-break:keep-all]">
                  {preset.idea}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default PlotrIdeaToWebtoonBar;
