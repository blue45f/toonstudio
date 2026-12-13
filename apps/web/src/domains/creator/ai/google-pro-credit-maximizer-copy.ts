/**
 * Google AI Pro 통합 소진 플래너 · AI Studio 95% 안전 배분기 · NotebookLM Plus 원고 바이블 영문 번역 사본.
 * 한국어 정본과 1:1로 대응하며 추가 과금 0(KRW 0) 표기 규율을 지킨다.
 */
import type {
  AiStudioAllocationLaneId,
  AiStudioAllocationPresetId,
  ExpiryPriorityTierId,
  NotebookLmAudioFocusId,
  NotebookLmWorldBibleInput,
} from "./google-pro-credit-maximizer";

export const AI_STUDIO_BILLING_BASIS_LABEL_EN =
  "Monthly developer credits (official AI Studio billing · 95% safety cutoff)";

export interface ExpiryTierEnCopy {
  readonly labelEn: string;
  readonly shortLabelEn: string;
  readonly resetCadenceEn: string;
  readonly urgencyTagEn: string;
  readonly summaryEn: string;
  readonly guardRuleEn: string;
  readonly svgSubEn: string;
  readonly svgHintEn: string;
}

export interface ExpiryPoolEnCopy {
  readonly nameEn: string;
  readonly quotaLabelEn: string;
  readonly webtoonRoleEn: string;
}

export const EXPIRY_TIER_COPY_EN: Readonly<Record<ExpiryPriorityTierId, ExpiryTierEnCopy>> = Object.freeze({
  "daily-reset": Object.freeze({
    labelEn: "Daily 00:00 UTC Reset Pools",
    shortLabelEn: "1. Daily Reset",
    resetCadenceEn: "Resets daily at 00:00 UTC",
    urgencyTagEn: "Spend First",
    summaryEn: "Use daily free allowances first before they expire overnight to save monthly credits.",
    guardRuleEn: "Moves to the next tier at the daily limit with zero paid overage (KRW 0).",
    svgSubEn: "Daily 00:00 UTC",
    svgHintEn: "CF · Gemini · Flow 50",
  }),
  "monthly-expiring": Object.freeze({
    labelEn: "Monthly Non-Rollover Plan Perks",
    shortLabelEn: "2. Monthly Expiry",
    resetCadenceEn: "Resets monthly (no rollover)",
    urgencyTagEn: "Use Within Cycle",
    summaryEn: "Plan non-rollover Google AI Pro benefits and monthly developer credits before cycle reset.",
    guardRuleEn: "AI Studio stops at the 95% safety cutoff (5% buffer) to keep extra billing at KRW 0.",
    svgSubEn: "No rollover · monthly",
    svgHintEn: "Flow · AI Studio · NLM",
  }),
  "retained-balance": Object.freeze({
    labelEn: "Retained Balances & MCP Free Slots",
    shortLabelEn: "3. Retained Balance",
    resetCadenceEn: "Stops when balance hits 0",
    urgencyTagEn: "Skips Zero-Balance",
    summaryEn: "Use pre-loaded balances and connected MCP free slots only; empty slots are skipped automatically.",
    guardRuleEn: "Auto-skips zero-balance slots and blocks auto-reload or extra paid charges.",
    svgSubEn: "Skips 0-balance slots",
    svgHintEn: "Claude · Meshy · MCP",
  }),
  "local-zero-cost": Object.freeze({
    labelEn: "KRW 0 Permanent Offline Local Engine",
    shortLabelEn: "4. KRW 0 Local",
    resetCadenceEn: "Always unlimited (offline)",
    urgencyTagEn: "Final Safety Net",
    summaryEn: "Keep drawing and assisting on-device even when every cloud free or credit pool reaches its cap.",
    guardRuleEn: "Runs offline at permanent KRW 0 cost with no external billing.",
    svgSubEn: "Permanent offline net",
    svgHintEn: "WASM64 · P2P · Ollama",
  }),
});

export const EXPIRY_POOL_COPY_EN: Readonly<Record<string, ExpiryPoolEnCopy>> = Object.freeze({
  "cloudflare-workers-ai-daily": Object.freeze({
    nameEn: "Cloudflare Workers AI",
    quotaLabelEn: "10,000 Neurons/day",
    webtoonRoleEn: "50+ episode dialogue indexing (bge-m3) and voice memo transcription (whisper)",
  }),
  "gemini-free-daily": Object.freeze({
    nameEn: "Gemini Free Daily Quota",
    quotaLabelEn: "Free daily request pool",
    webtoonRoleEn: "Finished-panel speech-bubble vision QA and fast multilingual TTS rehearsal",
  }),
  "google-flow-daily-free": Object.freeze({
    nameEn: "Google Flow Daily Free",
    quotaLabelEn: "50 free credits/day",
    webtoonRoleEn: "First-pass teaser clip tests and 16:9 cover keyframe drafts",
  }),
  "google-ai-pro-flow-monthly": Object.freeze({
    nameEn: "Google AI Pro Flow",
    quotaLabelEn: "1,000 credits/month",
    webtoonRoleEn: "Veo 3.1 Fast teaser shorts (10 credits/shot) and 16:9 series covers",
  }),
  "google-ai-studio-monthly-dev": Object.freeze({
    nameEn: "Google AI Studio",
    quotaLabelEn: AI_STUDIO_BILLING_BASIS_LABEL_EN,
    webtoonRoleEn: "Finished-panel vision QA, multilingual TTS rehearsal, and 1M-token long-arc checks",
  }),
  "notebooklm-plus-5x": Object.freeze({
    nameEn: "NotebookLM Plus",
    quotaLabelEn: "5x source & audio limits",
    webtoonRoleEn: "World-bible consolidation, reader teaser podcasts, and continuity briefings",
  }),
  "google-whisk-moodboard": Object.freeze({
    nameEn: "Whisk",
    quotaLabelEn: "Included reference remix",
    webtoonRoleEn: "Fast costume and environment palette moodboard exploration",
  }),
  "google-drive-pro-storage": Object.freeze({
    nameEn: "Google Drive Plan Storage",
    quotaLabelEn: "Included high-capacity storage",
    webtoonRoleEn: "Backups for large .toon manuscripts, .glb 3D props, and Flow .mp4 teasers",
  }),
  "claude-cache-batch-retained": Object.freeze({
    nameEn: "Claude 1h Prompt Cache + Batch",
    quotaLabelEn: "Up to 13,000 RPM · retained balance",
    webtoonRoleEn: "Batch continuity and character voice checks across 10 to 30 episodes",
  }),
  "meshy-retained-credits": Object.freeze({
    nameEn: "Meshy Retained Credits",
    quotaLabelEn: "Checked before use",
    webtoonRoleEn: "Korean webtoon 3D prop generation passing 100/100 glbforge checks",
  }),
  "connected-mcp-free-slots": Object.freeze({
    nameEn: "Connected MCP Free Slots",
    quotaLabelEn: "Canva · Figma · ElevenLabs 15s · GitHub Models",
    webtoonRoleEn: "Social cards, UI tokens, and 15s teaser voice checks (auto-skips 0 balance)",
  }),
  "rust-wasm64-engine": Object.freeze({
    nameEn: "Rust WASM64",
    quotaLabelEn: "KRW 0 in-browser engine",
    webtoonRoleEn: "High-speed local drawing, screentones, and layer math completely offline",
  }),
  "webgpu-webnn-local": Object.freeze({
    nameEn: "WebGPU / WebNN",
    quotaLabelEn: "KRW 0 device GPU/NPU acceleration",
    webtoonRoleEn: "On-device color adjustment and real-time canvas filter acceleration",
  }),
  "home-pc-p2p-runtime": Object.freeze({
    nameEn: "Home PC P2P",
    quotaLabelEn: "KRW 0 direct desktop link",
    webtoonRoleEn: "Offload 3D and rendering tasks directly to your personal workstation GPU",
  }),
  "ollama-local-llm": Object.freeze({
    nameEn: "Ollama",
    quotaLabelEn: "KRW 0 local model runtime",
    webtoonRoleEn: "Offline dialogue draft cleanup and episode setting memo summaries",
  }),
});

export const AI_STUDIO_PRESET_COPY_EN: Readonly<
  Record<AiStudioAllocationPresetId, { readonly labelEn: string; readonly descriptionEn: string }>
> = Object.freeze({
  balanced: Object.freeze({
    labelEn: "Weekly Serial Balance",
    descriptionEn: "Balances finished-panel vision QA, multilingual TTS, and long-arc continuity checks evenly.",
  }),
  "deadline-qa": Object.freeze({
    labelEn: "Deadline Panel QA Focus",
    descriptionEn: "Prioritizes pre-publish speech-bubble overlap and reading-flow vision QA.",
  }),
  "long-arc-bible": Object.freeze({
    labelEn: "Long-Arc Script & Lore",
    descriptionEn: "Focuses monthly quota on 1M-token long-arc scripts and multi-episode foreshadowing checks.",
  }),
  "motion-tts": Object.freeze({
    labelEn: "Multilingual TTS Rehearsal",
    descriptionEn: "Raises share for motion-webtoon pacing and global multilingual voice rehearsal.",
  }),
});

export const AI_STUDIO_LANE_COPY_EN: Readonly<
  Record<AiStudioAllocationLaneId, { readonly labelEn: string; readonly modelHintEn: string }>
> = Object.freeze({
  "vision-qa": Object.freeze({ labelEn: "Finished-Panel Vision QA", modelHintEn: "Gemini Vision QA" }),
  "tts-rehearsal": Object.freeze({ labelEn: "Multilingual TTS Rehearsal", modelHintEn: "Gemini TTS Audio" }),
  "long-script": Object.freeze({ labelEn: "1M-Token Long-Arc Script Check", modelHintEn: "Gemini Long Context" }),
});

export function describeWorkloadShareEn(lane: AiStudioAllocationLaneId, effectiveSafePct: number): string {
  if (effectiveSafePct <= 0) return "0% this cycle · fall back to daily free quota or KRW 0 local mode when needed";
  if (lane === "vision-qa") return `${effectiveSafePct}% of the 95% safe cap · prioritizes bubble overlap & eye-flow QA`;
  if (lane === "tts-rehearsal") return `${effectiveSafePct}% of the 95% safe cap · Korean & global dialogue pacing TTS rehearsal`;
  return `${effectiveSafePct}% of the 95% safe cap · 1M-token long-arc script & continuity analysis`;
}

export const AI_STUDIO_SETUP_CHECKLIST_EN: readonly string[] = Object.freeze([
  "Set official Google Cloud Billing alerts at 50%, 80%, and 95% to track monthly developer credit burn.",
  "Stop API calls at the 95% safety cutoff, keeping a 5% buffer so extra billing stays KRW 0.",
  "Spend daily 00:00 UTC Gemini free quota first and reserve monthly credits for long-arc and deadline checks.",
  "Keep auto-reload and unlimited pay-as-you-go off, continuing on local Rust WASM64 and Ollama once capped.",
]);

export const DEFAULT_NOTEBOOK_LM_BIBLE_INPUT_EN: NotebookLmWorldBibleInput = Object.freeze({
  title: "Seoul Midnight Pawnshop",
  genre: "Urban Fantasy · Mystery",
  characterNotes:
    "- Kang Seoyun (28, shop owner): polite formal speech with clients, casual soliloquy only when appraising memories.\n- Park Dohyun (24, night-shift clerk): brisk colloquial tone, skilled at restoring old books, left-wrist scar continuity.",
  episodeSynopsisOrScript:
    "[Episodes 1-3 Core Beat]\nAt midnight on a rainy Tuesday, an antique pocket watch arrives at Seoyun's pawnshop. The engraving inside matches a subway line map that vanished three years ago, and Dohyun uncovers an Episode 4 clue on the customer's slip.",
  audioFocus: "editor-continuity-briefing",
  locale: "en",
});

export function buildNotebookLmEnglishPrompts(
  title: string,
  genre: string,
): Readonly<Record<NotebookLmAudioFocusId, { readonly labelEn: string; readonly audienceEn: string; readonly promptEn: string }>> {
  const readerPromoPromptEn = [
    `[${title} · Reader Promo Podcast Audio Overview Instructions]`,
    `Introduce the world hook, key relationship tension, and Episodes 1-3 highlights for ${genre} readers in a 3-5 minute two-host conversation.`,
    "Avoid major twists and ending spoilers, use only the canonical names and speech traits from the world bible, and close with a hook for the next episode.",
  ].join("\n");

  const editorBriefingPromptEn = [
    `[${title} · Editor Continuity Audit Briefing Audio Overview Instructions]`,
    `Review the ${genre} world bible against the episode synopsis and script from a webtoon editor's perspective.`,
    "Prioritize: 1) character address or speech-register drift, 2) timeline, location, or prop continuity conflicts, and 3) planted foreshadowing clues missing a payoff plan.",
  ].join("\n");

  return Object.freeze({
    "reader-promo-podcast": Object.freeze({
      labelEn: "Reader Promo Podcast",
      audienceEn: "Reader acquisition · launch teaser",
      promptEn: readerPromoPromptEn,
    }),
    "editor-continuity-briefing": Object.freeze({
      labelEn: "Editor Continuity Briefing",
      audienceEn: "Pre-deadline lore & plot check",
      promptEn: editorBriefingPromptEn,
    }),
  });
}

export function buildNotebookLmEnglishMarkdown(params: {
  readonly title: string;
  readonly genre: string;
  readonly characterNotes: string;
  readonly episodeSynopsisOrScript: string;
  readonly activeLabelEn: string;
  readonly readerPromoPromptEn: string;
  readonly editorBriefingPromptEn: string;
}): string {
  return [
    `# ${params.title} — World Bible (NotebookLM Plus Source)`,
    "",
    `- **Series Title**: ${params.title}`,
    `- **Genre**: ${params.genre}`,
    `- **Selected Audio Overview Mode**: ${params.activeLabelEn}`,
    "- **Usage Policy**: Prepared for Google AI Pro NotebookLM Plus 5x source limit (extra billing KRW 0)",
    "",
    "## 1. Character Profiles & Speech Rules",
    params.characterNotes,
    "",
    "## 2. Episode Synopsis & Script",
    params.episodeSynopsisOrScript,
    "",
    "## 3. NotebookLM Plus Audit Questions",
    "- List any lines where character honorifics or speech rules conflict with the profile table.",
    "- Check recurring props, injuries or scars, and day/weather timeline continuity.",
    "- Extract 3 unresolved foreshadowing clues and suggest next-episode callbacks.",
    "",
    "## 4. Audio Overview Custom Prompts",
    "### A. Reader Promo Podcast",
    "```text",
    params.readerPromoPromptEn,
    "```",
    "",
    "### B. Editor Continuity Briefing",
    "```text",
    params.editorBriefingPromptEn,
    "```",
    "",
  ].join("\n");
}
