import {
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
// AI 자동 채색 패널 — 선택 선화 이미지를 텍스트 지시로 채색.
// Presentation only; colorize + notice gate owned by parent.
import { Loader2, Wand2 } from "lucide-react";
import { StudioReferencePalettePanel } from "./reference-palette/StudioReferencePalettePanel";
import { applyReferencePalettePrompt, parseReferencePalettePrompt } from "./reference-palette/studio-reference-palette";
import { useReferencePaletteText } from "./reference-palette/studio-reference-palette-i18n";

import { useStudioServerFreeImageStatus } from "../workspace/server-ai-client";
import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { STUDIO_AI_COLORIZE_PRESETS } from "./studio-ai-assist-ux";
import {
  compileColorizeHintPrompt,
  STUDIO_AI_COLORIZE_HINT_GROUPS,
} from "./studio-ai-colorize-hints";
import {
  applyColorizePalettePrompt,
  STUDIO_AI_COLORIZE_PALETTES,
} from "./studio-ai-colorize-palettes";
import { aiStatusText, freeImageDataTermsSuffix } from "./studio-ai-status-i18n";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { buildColorizeLayerGuarantee } from "./colorize-layer-guarantee";
import {
  buildGenerationSafetyNotice,
  checkStudioGenerationPrompt,
} from "./generation-safety";
import { StudioAiConnectionBadge } from "./StudioAiConnectionBadge";
import {
  StudioColorizeLayerGuaranteeStrip,
  StudioGenerationSafetyNoticePanel,
} from "./StudioGenerationWiringPanels";
import { cn } from "@/shared/lib/utils";

export function StudioAiColorizePanel({
  configured,
  prompt,
  onPromptChange,
  busy,
  error,
  onColorize,
  onCancel,
  onPickColor,
  referenceTargetKey,
}: {
  configured: boolean;
  prompt: string;
  onPromptChange: (value: string) => void;
  busy: boolean;
  error: string | null;
  onColorize: () => void;
  onCancel?: () => void;
  onPickColor?: (color: string) => void;
  referenceTargetKey?: string;
}) {
  // 개인 키가 없으면 서버 무료 참조 편집(FLUX.2 klein)으로 채색한다.
  const serverFreeImage = useStudioServerFreeImageStatus();
  const freeImage = !configured && serverFreeImage?.configured && serverFreeImage.references?.configured ? serverFreeImage : null;
  const ready = configured || freeImage !== null;
  const referenceText = useReferencePaletteText();
  const parsedPrompt = parseReferencePalettePrompt(prompt);
  const basePrompt = parsedPrompt.ok ? parsedPrompt.value.basePrompt : prompt;
  const promptCheck = checkStudioGenerationPrompt(basePrompt);
  const safetyBlocked = promptCheck.verdict === "blocked";
  const canRun =
    ready && !busy && parsedPrompt.ok && prompt.trim().length > 0 && !safetyBlocked;
  const changeBasePrompt = (value: string) => {
    const base = value.slice(0, 300);
    if (!parsedPrompt.ok) { onPromptChange(base); return; }
    const next = applyReferencePalettePrompt(base, parsedPrompt.value.regions);
    if (next.ok) onPromptChange(next.value);
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-line bg-panel/50 p-3"
      data-studio-ai-colorize-panel="true"
    >
      <div className="flex items-center gap-1.5 text-sm font-bold text-fg">
        <Wand2 size={14} className="text-accent" aria-hidden />
        {translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", "AI 자동 채색")} <StudioAiConnectionBadge configured={ready} /></div>

      {freeImage ? (
        <p data-testid="ai-colorize-free-notice" className="rounded-lg border border-accent/30 bg-accent/5 p-2 text-xs leading-relaxed text-fg-2">
          {aiStatusText("studio.aiStatus.freeImageColorizeNotice", { count: freeImage.userDailyLimit }, "개인 이미지 키 없이 무료 이미지 AI로 채색해요. 로그인이 필요하고, 선택한 선화가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 한국어 지시는 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 색은 1024×1024 안에서 칠해 원래 크기로 늘린 뒤 선화의 원래 선을 그 위에 다시 얹고(이미 색이 있는 그림은 새로 칠해요), 한 번에 하루 무료 장수({count}장) 중 1장을 써요.")}
          {freeImageDataTermsSuffix(freeImage)}
        </p>
      ) : null}
      {!ready ? (
        <AiRecoveryNotice
          code="not_configured"
          message="채색 지시를 먼저 준비할 수 있어요. 실행하려면 통합 AI 설정에서 개인 이미지 API 키와 편집 모델을 연결하세요."
          compact
        />
      ) : null}

      <div className="flex flex-wrap gap-1">
        {STUDIO_AI_COLORIZE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            title={preset.prompt}
            disabled={busy}
            onClick={() => changeBasePrompt(preset.prompt)}
            className={cn(
              "rounded-full border border-line bg-card inline-flex min-h-11 items-center px-2.5 py-1 text-xs font-semibold text-fg-3",
              STUDIO_FOCUS_RING,
              "hover:border-accent/40 hover:text-fg disabled:opacity-50"
            )}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="space-y-1">
        <p className="text-xs font-semibold text-fg-2">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", "색 힌트: 고르면 채색 지시에 덧붙어요")}</p>
        {STUDIO_AI_COLORIZE_HINT_GROUPS.map((group) => (
          <div key={group.id} className="flex flex-wrap items-center gap-1">
            <span className="w-10 shrink-0 text-xs font-semibold text-fg-3">
              {translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", group.label)}
            </span>
            {group.options.map((option) => (
              <button
                key={option.id}
                type="button"
                disabled={busy}
                onClick={() => changeBasePrompt(compileColorizeHintPrompt(basePrompt, { [group.id]: option.id }))}
                className={cn(
                  "rounded-full border border-line bg-card inline-flex min-h-11 items-center px-2.5 py-1 text-xs font-semibold text-fg-3",
                  STUDIO_FOCUS_RING,
                  "hover:border-accent/40 hover:text-fg disabled:opacity-50"
                )}
              >
                {translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", option.label)}
              </button>
            ))}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-1">
          <span className="w-10 shrink-0 text-xs font-semibold text-fg-3">
            {translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", "팔레트")}
          </span>
          {STUDIO_AI_COLORIZE_PALETTES.map((palette) => (
            <button
              key={palette.id}
              type="button"
              disabled={busy}
              onClick={() => changeBasePrompt(applyColorizePalettePrompt(basePrompt, palette.id))}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border border-line bg-card inline-flex min-h-11 items-center px-2.5 py-1 text-xs font-semibold text-fg-3",
                STUDIO_FOCUS_RING,
                "hover:border-accent/40 hover:text-fg disabled:opacity-50"
              )}
            >
              <span className="flex" aria-hidden>
                {palette.swatches.map((swatch) => (
                  <span key={swatch} className="size-2 rounded-full border border-line" style={{ backgroundColor: swatch }} />
                ))}
              </span>
              {translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", palette.label)}
            </button>
          ))}
        </div>
      </div>

      <StudioReferencePalettePanel prompt={prompt} onPromptChange={onPromptChange} busy={busy} onPickColor={onPickColor} referenceTargetKey={referenceTargetKey} />
      {!parsedPrompt.ok ? <p role="alert" className="text-xs text-bad">{referenceText(parsedPrompt.error)}</p> : null}
      <input
        type="text"
        value={basePrompt}
        onChange={(e) => changeBasePrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && canRun) onColorize();
        }}
        placeholder={translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", "예: 파스텔톤 웹툰 셀 채색, 부드러운 그림자")}
        disabled={busy}
        className="w-full rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent disabled:opacity-60"
      />

      <StudioColorizeLayerGuaranteeStrip
        guarantee={buildColorizeLayerGuarantee({ source: "cloud-flat" })}
      />
      <StudioGenerationSafetyNoticePanel
        notice={buildGenerationSafetyNotice({
          phase: busy ? "during" : "before",
          privacy: "cloud-provider",
          prompt: basePrompt,
        })}
      />

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onColorize}
          disabled={!canRun}
          className={cn(
            "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-sm font-bold text-on-accent",
            STUDIO_EASE,
            "hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60"
          )}
        >
          {busy ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Wand2 size={14} aria-hidden />}
          {busy ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", "채색하는 중…") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiColorizePanel", "ko", "선택 이미지 채색")}
        </button>
        {busy && onCancel ? (
          <button
            type="button"
            data-testid="ai-colorize-cancel-btn"
            onClick={onCancel}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-xs font-bold text-fg-2 transition-colors hover:bg-raised"
          >
            취소
          </button>
        ) : null}
      </div>

      {error ? (
        <AiRecoveryNotice
          message={error}
          onRetry={canRun ? onColorize : undefined}
          compact
        />
      ) : null}
    </div>
  );
}
