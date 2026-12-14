/**
 * 제품별 한도 확인·수동 비율 계획·NotebookLM 원고 바이블의 영문 문구.
 * 계정 조회나 자동 과금 차단을 실행한 것처럼 표현하지 않는다.
 */
import { FLOW_VIDEO_PRESETS } from "../promo/video-credit-budget";

import type {
  AiStudioAllocationLaneId,
  AiStudioAllocationPresetId,
  ExpiryPriorityTierId,
  NotebookLmAudioFocusId,
  NotebookLmWorldBibleInput,
} from "./google-pro-credit-maximizer";

export const AI_STUDIO_BILLING_BASIS_LABEL_EN =
  "Separately claimed Cloud developer credits · allocation plan · account unverified";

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
    labelEn: "Check Each Product's Daily Allowance",
    shortLabelEn: "1. Daily Reset",
    resetCadenceEn: "Check product and model reset times",
    urgencyTagEn: "Check Remaining Quota",
    summaryEn: "Check each service's remaining daily allowance and reset time before scheduling work.",
    guardRuleEn: "This list does not query quotas. Hold execution until free eligibility and cost are confirmed.",
    svgSubEn: "Product-specific reset",
    svgHintEn: "CF · Gemini · Flow images",
  }),
  "monthly-expiring": Object.freeze({
    labelEn: "Included Limits by Subscription Product",
    shortLabelEn: "2. Plan Allowances",
    resetCadenceEn: "Check each product's allowance and renewal",
    urgencyTagEn: "Separate Balances",
    summaryEn: "Keep video, music, notebook, and storage benefits separate. Published allowances are not current balances.",
    guardRuleEn: "Flow video, music, and app quotas are separate. Do not switch to Cloud APIs or purchased funds automatically.",
    svgSubEn: "Product-specific renewal",
    svgHintEn: "Flow · Music · NotebookLM",
  }),
  "retained-balance": Object.freeze({
    labelEn: "Free Grants Requiring Separate Verification",
    shortLabelEn: "3. Free Grants",
    resetCadenceEn: "Check grant expiry and eligible services",
    urgencyTagEn: "Hold If Unverified",
    summaryEn: "Check the origin and expiry of promotional grants. Total balance or a connected tool does not prove free eligibility.",
    guardRuleEn: "This plan excludes purchased funds, top-ups, and paid fallback. No account billing controls are connected.",
    svgSubEn: "Verify source and expiry",
    svgHintEn: "Cloud · Claude · MCP",
  }),
  "local-zero-cost": Object.freeze({
    labelEn: "Local Tools on Your Device",
    shortLabelEn: "4. KRW 0 Local",
    resetCadenceEn: "Check installation, capacity, and supported features",
    urgencyTagEn: "Prepare Separately",
    summaryEn: "Check available local editing and inference tools when cloud free allowances are unavailable.",
    guardRuleEn: "This list does not launch tools or switch routes. Confirm installation and device readiness first.",
    svgSubEn: "Check device readiness",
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
    nameEn: "Gemini Daily Limits",
    quotaLabelEn: "Check web/API and model eligibility separately",
    webtoonRoleEn: "Public-panel vision QA; verify TTS support and cost separately",
  }),
  "google-flow-daily-free": Object.freeze({
    nameEn: "Google Flow Daily Video Allowance",
    quotaLabelEn: "Published allowance: 50 credits/day; check actual balance",
    webtoonRoleEn: "Plan short clips after checking the current model, settings, and displayed cost",
  }),
  "google-ai-pro-flow-monthly": Object.freeze({
    nameEn: "Google Flow Subscription Video",
    quotaLabelEn: "Plan-specific monthly allowance; check balance and renewal",
    webtoonRoleEn: `${FLOW_VIDEO_PRESETS.map((preset) => preset.label).join(" / ")} · confirm cost for selected settings`,
  }),
  "google-flow-music-monthly": Object.freeze({
    nameEn: "Flow Music",
    quotaLabelEn: "Music credits are separate from video",
    webtoonRoleEn: "Plan background music after checking benefit activation, region, and free allowance",
  }),
  "google-ai-studio-monthly-dev": Object.freeze({
    nameEn: "Google Cloud Developer Credits",
    quotaLabelEn: AI_STUDIO_BILLING_BASIS_LABEL_EN,
    webtoonRoleEn: "Check claimed benefits, billing account, eligible APIs, and grant expiry; separate from AI Studio web quotas",
  }),
  "notebooklm-plus-5x": Object.freeze({
    nameEn: "NotebookLM",
    quotaLabelEn: "Check this account's current source and audio limits",
    webtoonRoleEn: "Prepare world bibles and audio briefings manually; separate from video balances",
  }),
  "google-flow-image-daily": Object.freeze({
    nameEn: "Google Flow Images",
    quotaLabelEn: "Nano Banana 3 · 0 credits · separate daily quota",
    webtoonRoleEn: "Covers, keyframes, and references use an image allowance separate from video credits",
  }),
  "google-drive-pro-storage": Object.freeze({
    nameEn: "Google Drive Plan Storage",
    quotaLabelEn: "Included high-capacity storage",
    webtoonRoleEn: "Backups for large .toon manuscripts, .glb 3D props, and Flow .mp4 teasers",
  }),
  "claude-cache-batch-retained": Object.freeze({
    nameEn: "Claude Cache and Batch APIs",
    quotaLabelEn: "Check Console grants and request limits",
    webtoonRoleEn: "Plan public-script reviews after verifying free grant eligibility for the API",
  }),
  "meshy-retained-credits": Object.freeze({
    nameEn: "Meshy Free or Included Allowance",
    quotaLabelEn: "Exclude purchased funds; verify eligibility and expiry",
    webtoonRoleEn: "Plan public 3D prop generation and quality checks",
  }),
  "connected-mcp-free-slots": Object.freeze({
    nameEn: "Verify Each Connected MCP Allowance",
    quotaLabelEn: "A connection does not verify free eligibility",
    webtoonRoleEn: "Check supported features in Canva, Figma, ElevenLabs, and GitHub Models",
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
    descriptionEn: "Focuses monthly quota on long-arc scripts within the selected model context and multi-episode foreshadowing checks.",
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
  "long-script": Object.freeze({ labelEn: "Long-Arc Script Check", modelHintEn: "Gemini Long Context" }),
});

export function describeWorkloadShareEn(lane: AiStudioAllocationLaneId, plannedPct: number): string {
  if (plannedPct <= 0) return "0% planned · check free eligibility and request cost before reallocating";
  if (lane === "vision-qa") return `${plannedPct}% of the total planned for public-panel vision QA`;
  if (lane === "tts-rehearsal") return `${plannedPct}% of the total planned for TTS after eligibility checks`;
  return `${plannedPct}% of the total planned for long-script review after checking model context limits`;
}

export const AI_STUDIO_SETUP_CHECKLIST_EN: readonly string[] = Object.freeze([
  "Verify claimed developer benefits, billing account, free grant origin, eligible APIs, and grant expiry. AI Studio web quotas are separate.",
  "The 95% allocation and 5% reserve are planning examples. Cloud budget alerts and this calculation do not stop API calls or enforce billing limits.",
  "Reserve in-flight cost and maximum input, output, and tool costs before execution. Hold any request whose upper bound exceeds the remaining free grant.",
  "Do not use routes that can consume purchased funds, auto-reload, or postpaid billing. Prepare a plan only until actual spending controls are verified.",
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
    `# ${params.title} — World Bible (NotebookLM Source)`,
    "",
    `- **Series Title**: ${params.title}`,
    `- **Genre**: ${params.genre}`,
    `- **Selected Audio Overview Mode**: ${params.activeLabelEn}`,
    "- **Usage Policy**: Manual NotebookLM upload after checking account limits and publication rights; account not queried",
    "",
    "## 1. Character Profiles & Speech Rules",
    params.characterNotes,
    "",
    "## 2. Episode Synopsis & Script",
    params.episodeSynopsisOrScript,
    "",
    "## 3. NotebookLM Audit Questions",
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
