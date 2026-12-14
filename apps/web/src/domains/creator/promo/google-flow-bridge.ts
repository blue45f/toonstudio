import {
  PROMO_ENDING_SECONDS, PROMO_FPS, PROMO_MOTION_LABELS, PROMO_STYLE_LABELS, promoCaptionEntries,
  promoDataUrl, promoMaxPanels, promoSrt, promoTimeline, promoVtt,
  type PromoCamera, type PromoMotion, type PromoPanel, type PromoProject, type PromoRatio, type PromoScene, type PromoStyle,
} from "./promo-model";
import type { PromoHookArchetypeId } from "./studio-promo-csv";
import {
  estimateFlowVideoCredits, normalizeFlowBalance, isFlowVideoPreset,
  type FlowSubscriptionPlan, type FlowVideoPreset,
} from "./video-credit-budget";

export const GOOGLE_FLOW_URL = "https://flow.google.com";
export const GOOGLE_FLOW_LABS_URL = "https://labs.google/fx/tools/flow";
export const GOOGLE_FLOW_MODELS = ["Omni Flash 1.2", "Veo 3.1 Lite", "Nano Banana 3"] as const;
export const GOOGLE_FLOW_PACK_FILENAME = "toonstudio-google-flow-pack.json";
export const GOOGLE_FLOW_MAX_VIDEO_BYTES = 120 * 1024 * 1024;
export const GOOGLE_FLOW_ALLOWED_VIDEO_MIMES = ["video/mp4", "video/webm"] as const;
export const GOOGLE_FLOW_STAGE_MOOD_IMAGE = "/images/atelier-flow-promo-stage.webp";
export const GOOGLE_FLOW_STAGE_MOOD_WIDTH = 1280;
export const GOOGLE_FLOW_STAGE_MOOD_HEIGHT = 720;
export const ATELIER_ART_DIRECTION_LOCK =
  "Warm sunlit ToonStudio atelier palette: natural cream paper light, calm pine green and oak wood accents, crisp clean ink linework; exclude dark gothic backdrops, purple or cyan neon glow, fantasy crystal orbs, chibi slop, and watermark artifacts";

/** Valid 16x9 slate PNG used when headless environments cannot decode video frames to canvas. */
export const GOOGLE_FLOW_FALLBACK_KEYFRAME_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAE0lEQVR4nGOQUDIgCTGMahgUGgBShjuhTGemQQAAAABJRU5ErkJggg==";

export type GoogleFlowModelName = (typeof GOOGLE_FLOW_MODELS)[number];
export type GoogleFlowVideoMime = (typeof GOOGLE_FLOW_ALLOWED_VIDEO_MIMES)[number];
export type GoogleFlowModelPreset = FlowVideoPreset;
export type GoogleFlowIngredientKind = "style" | "character" | "environment";
export type GoogleFlowShotRole = "opening-hook" | "development" | "climax" | "closing-beat";

export interface GoogleFlowIngredient {
  id: string;
  kind: GoogleFlowIngredientKind;
  label: string;
  sourcePanelId: string | null;
  hasEmbeddedReferenceImage: boolean;
  anchorPrompt: string;
  usageHintKo: string;
}

export interface GoogleFlowShot {
  shotNumber: number;
  panelId: string;
  startSec: number;
  durationSec: number;
  aspectRatio: PromoRatio;
  caption: string;
  description: string;
  motion: PromoMotion;
  cameraDirection: string;
  transitionNote: string;
  effectNote: string;
  hookRole: GoogleFlowShotRole;
  ingredientIds: string[];
  videoPrompt: string;
  generationSeconds: number | null;
  estimatedCredits: number | null;
  outputCount: 1;
  priority: "standard";
}

export interface GoogleFlowCreditTierGuidance {
  accountVerified: false;
  balanceSource: "user-entered" | "unconfirmed";
  availableVideoCredits: number | null;
  remainingVideoCredits: number | null;
  withinBudget: boolean | null;
  modelLabel: string;
  summaryKo: string;
  summaryEn: string;
  recommendationKo: string;
  recommendationEn: string;
}

export interface GoogleFlowProductionPackOptions {
  hookArchetype?: PromoHookArchetypeId;
  modelPreset?: GoogleFlowModelPreset;
  subscriptionPlan?: FlowSubscriptionPlan;
  remainingVideoCredits?: number | null;
  /** ToonStudio 공식 아틀리에 아트 디렉션(따뜻한 자연광·크림 종이·소나무 그린·오크 우드·네온/워터마크 배제) 고정 여부 (기본 true) */
  applyAtelierArtDirectionLock?: boolean;
}

export interface GoogleFlowProductionPack {
  version: 1;
  targetTool: "google-flow";
  models: readonly GoogleFlowModelName[];
  flowUrl: string;
  fallbackFlowUrl: string;
  generatedFromTitle: string;
  style: PromoStyle;
  hookArchetype: PromoHookArchetypeId;
  modelPreset: GoogleFlowModelPreset;
  atelierArtDirectionLocked: boolean;
  aspectRatio: PromoRatio;
  totalSeconds: number;
  endingCta: string;
  estimatedCredits: number | null;
  creditTierGuidance: GoogleFlowCreditTierGuidance;
  executionMode: "plan-only";
  spendScope: "free-or-included";
  costAssumptions: { outputCountPerShot: 1; priority: "standard"; settingsVerified: false };
  ingredients: GoogleFlowIngredient[];
  shots: GoogleFlowShot[];
  clipboardPromptText: string;
}

export type GoogleFlowVideoValidationResult =
  | { ok: true; mime: GoogleFlowVideoMime; sizeBytes: number; name: string }
  | { ok: false; reason: string };

export interface GoogleFlowCaptionPairingSummary {
  captionCount: number;
  srtFilename: string;
  vttFilename: string;
  srtContent: string;
  vttContent: string;
  projectSeconds: number;
  clipDurationSec: number | null;
  durationDeltaSec: number | null;
  alignmentNoteKo: string;
}

const MODEL_PRESET_META: Record<GoogleFlowModelPreset, { label: string; promptEngineLabel: string }> = {
  "omni-flash-360p": { label: "Omni Flash 1.2 · 360p", promptEngineLabel: "Omni Flash 1.2 (360p)" },
  "omni-flash-720p": { label: "Omni Flash 1.2 · 720p", promptEngineLabel: "Omni Flash 1.2 (720p)" },
  "veo-lite": { label: "Veo 3.1 Lite · 720p", promptEngineLabel: "Veo 3.1 Lite (720p, reference images)" },
};

const STYLE_VISUAL_DIRECTIVES: Record<PromoStyle, string> = {
  cinematic:
    "Korean webtoon manhwa cinema style, crisp cel-shaded linework, dramatic rim lighting, deep atmospheric depth of field, subtle film grain",
  romance:
    "Korean romance webtoon illustration style, soft pastel rim glow, warm golden hour bloom, delicate ink linework, gentle floating bokeh",
  action:
    "High-impact Korean action webtoon anime style, dynamic ink speed strokes, high-contrast directional lighting, crisp kinetic energy, bold shadows",
  mystery:
    "Korean thriller mystery webtoon style, moody desaturated shadows, cool nocturnal moonlight, tense architectural framing, atmospheric fog",
};

const HOOK_DIRECTIVES: Record<PromoHookArchetypeId, { labelKo: string; promptCue: string }> = {
  "cliffhanger-0to3s": {
    labelKo: "클리프행어 결말 선공개 훅 (0~3초)",
    promptCue: "Immediate cold-open climax framing in the first 2 seconds, heightened emotional suspense",
  },
  "worldview-lore-reveal": {
    labelKo: "세계관·로어 시네마틱 타이틀 훅",
    promptCue: "Grand establishing depth revealing the world architecture before pulling into the lead subject",
  },
  "character-voice-tease": {
    labelKo: "주인공 결정적 대사·독백 훅",
    promptCue: "Expressive close-up facial performance with subtle breathing and eye focus built for voiceover lip-free narration",
  },
  "action-beat-drop": {
    labelKo: "BGM 비트 드롭 & 고속 컷 전환",
    promptCue: "Punchy kinetic cut timing synchronized to an upbeat bass drop with crisp silhouette readability",
  },
};

const MOTION_CAMERA_DIRECTIONS: Record<PromoMotion, string> = {
  "push-in": "Slow cinematic dolly push-in toward the focal subject",
  "pull-out": "Steady camera pull-out revealing surrounding story environment",
  "pan-left": "Smooth horizontal camera pan from right to left across the panel",
  "pan-right": "Smooth horizontal camera pan from left to right across the panel",
  "pan-up": "Controlled vertical tilt-up from foreground to character eyes or sky",
  "pan-down": "Controlled vertical tilt-down revealing the scene from top to ground",
  still: "Locked tripod framing with subtle living atmospheric motion only",
  drift: "Gentle diagonal floating camera drift with natural parallax separation",
  orbit: "Subtle curved camera orbit around the hero subject preserving clean perspective",
  impact: "Punchy rapid zoom-in on beat with damped micro camera shake",
  float: "Dreamy weightless handheld float with soft breathing cadence",
  "diagonal-reveal": "Sweeping diagonal reveal gliding from lower corner across the focal point",
  "arc-left": "Graceful leftward camera arc keeping the subject centered",
  "arc-right": "Graceful rightward camera arc keeping the subject centered",
  breathing: "Intimate subtle micro-breathing zoom maintaining calm emotional focus",
  "impact-settle": "Energetic fast entry zoom that settles smoothly onto a composed hero hold",
};

const TRANSITION_NOTES: Record<NonNullable<PromoPanel["transition"]>, string> = {
  fade: "Soft fade transition",
  dissolve: "Smooth cross-dissolve continuity",
  wipe: "Directional left-to-right wipe cut",
  cut: "Crisp hard cut on beat",
};

const EFFECT_NOTES: Record<NonNullable<PromoPanel["effect"]>, string> = {
  none: "Clean atmosphere without extra particle overlay",
  rain: "Fine atmospheric rain streaks catching rim light",
  snow: "Drifting snow motes in layered parallax depth",
  embers: "Warm floating embers drifting across shadows",
  speedlines: "Dynamic stylized anime motion lines framing the edges",
};

function roundSeconds(value: number): number {
  return Math.round(value * 100) / 100;
}

function cleanSingleLine(value: string, maxChars: number): string {
  const collapsed = value.replace(/\s+/gu, " ").trim();
  if (collapsed.length <= maxChars) return collapsed;
  return `${collapsed.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function describeCustomCamera(camera: PromoCamera): string {
  const dx = camera.to.x - camera.from.x;
  const dy = camera.to.y - camera.from.y;
  const dz = camera.to.zoom - camera.from.zoom;
  const parts: string[] = [];
  if (Math.abs(dz) >= 0.05) {
    parts.push(
      dz > 0
        ? `zoom in (${camera.from.zoom.toFixed(2)}x -> ${camera.to.zoom.toFixed(2)}x)`
        : `zoom out (${camera.from.zoom.toFixed(2)}x -> ${camera.to.zoom.toFixed(2)}x)`,
    );
  }
  if (Math.abs(dx) >= 0.04) {
    parts.push(dx > 0 ? "pan right" : "pan left");
  }
  if (Math.abs(dy) >= 0.04) {
    parts.push(dy > 0 ? "tilt down" : "tilt up");
  }
  const move = parts.length > 0 ? parts.join(", ") : "steady composed hold";
  return `Custom keyframed camera: ${move} (${camera.easing} easing)`;
}

function safeResolveTimeline(project: PromoProject): PromoScene[] {
  if (!project.panels.length) return [];
  const cap = promoMaxPanels(project.seconds);
  if (project.panels.length <= cap) {
    return promoTimeline(project);
  }
  const availableFrames = Math.max(
    project.panels.length,
    project.seconds * PROMO_FPS - PROMO_ENDING_SECONDS * PROMO_FPS,
  );
  const perPanel = Math.max(1, Math.floor(availableFrames / project.panels.length));
  return project.panels.map((panel, index) => ({
    panel,
    from: index * perPanel,
    duration:
      index === project.panels.length - 1
        ? Math.max(1, availableFrames - index * perPanel)
        : perPanel,
  }));
}

function buildIngredients(project: PromoProject, applyAtelierArtDirectionLock: boolean): GoogleFlowIngredient[] {
  const title = cleanSingleLine(project.title || "웹툰 예고편", 60);
  const styleLabel = PROMO_STYLE_LABELS[project.style];
  const styleDirective = STYLE_VISUAL_DIRECTIVES[project.style];
  const brandColor = project.presentation?.brandColor ?? "#94b8ff";
  const brandText = cleanSingleLine(project.presentation?.brandText ?? "", 40);
  const atelierLockSuffix = applyAtelierArtDirectionLock ? `; ${ATELIER_ART_DIRECTION_LOCK}` : "";

  const ingredients: GoogleFlowIngredient[] = [
    {
      id: "style-anchor",
      kind: "style",
      label: `스타일 앵커 · ${styleLabel}`,
      sourcePanelId: project.panels[0]?.id ?? null,
      hasEmbeddedReferenceImage: Boolean(project.panels[0]?.src),
      anchorPrompt: `${styleDirective}; unified color accent ${brandColor}${brandText ? `; editorial mood "${brandText}"` : ""}; aspect ratio ${project.ratio}; consistent Korean manhwa ink line weight across every shot${atelierLockSuffix}.`,
      usageHintKo: "Google Flow Ingredients에 대표 웹툰 컷 1장을 스타일 앵커로 올리면 모든 샷의 선화·색감을 일정하게 유지해요.",
    },
  ];

  const usedIngredientIds = new Set<string>(ingredients.map((item) => item.id));
  const allocateUniqueCharacterId = (preferredSlug: string): string => {
    const safeSlug = preferredSlug.replace(/[^a-z0-9_-]/giu, "-").replace(/-+/gu, "-").replace(/^-|-$/gu, "") || "anchor";
    let candidate = `character-${safeSlug}`;
    let seq = 2;
    while (usedIngredientIds.has(candidate)) {
      candidate = `character-${safeSlug}-${seq}`;
      seq += 1;
    }
    usedIngredientIds.add(candidate);
    return candidate;
  };

  const characterIds = new Set<string>();
  const speakers = project.voiceStudio?.speakers ?? [];
  for (const speaker of speakers.slice(0, 2)) {
    const cleanName = cleanSingleLine(speaker.name, 30);
    if (!cleanName || characterIds.has(cleanName.toLowerCase())) continue;
    characterIds.add(cleanName.toLowerCase());
    const linkedClip = project.voiceStudio?.clips.find((clip) => clip.speakerId === speaker.id);
    const matchedPanel = linkedClip?.panelId
      ? project.panels.find((panel) => panel.id === linkedClip.panelId)
      : project.panels[0];
    ingredients.push({
      id: allocateUniqueCharacterId(`speaker-${speaker.id || ingredients.length}`),
      kind: "character",
      label: `캐릭터 앵커 · ${cleanName}`,
      sourcePanelId: matchedPanel?.id ?? null,
      hasEmbeddedReferenceImage: Boolean(matchedPanel?.foregroundSrc || matchedPanel?.src),
      anchorPrompt: `Lead character "${cleanName}" from "${title}", preserve exact facial structure, hairstyle, and costume details across all camera angles; ${styleDirective}.`,
      usageHintKo: matchedPanel?.foregroundSrc
        ? "전경 레이어(투명 캐릭터 컷)를 캐릭터 재료 슬롯에 넣으면 인물 일관성이 높아져요."
        : "해당 인물이 선명하게 나온 컷을 크롭해 캐릭터 재료 슬롯에 첨부해 주세요.",
    });
  }

  // Add up to 2 panel-derived visual anchors when no speakers or when foreground layers exist
  const foregroundPanels = project.panels.filter((panel) => Boolean(panel.foregroundSrc));
  const firstPanel = project.panels[0];
  const candidatePanels =
    foregroundPanels.length > 0
      ? foregroundPanels.slice(0, 2)
      : ingredients.length === 1 && firstPanel
        ? [firstPanel]
        : [];

  for (const panel of candidatePanels) {
    if (ingredients.some((item) => item.kind === "character" && item.sourcePanelId === panel.id)) {
      continue;
    }
    const index = project.panels.findIndex((item) => item.id === panel.id);
    const subjectText = cleanSingleLine(panel.description || panel.caption || `${title} 주요 인물`, 90);
    ingredients.push({
      id: allocateUniqueCharacterId(`panel-${panel.id || index + 1}`),
      kind: "character",
      label: `인물·전경 앵커 · 컷 ${index + 1}`,
      sourcePanelId: panel.id,
      hasEmbeddedReferenceImage: Boolean(panel.foregroundSrc || panel.src),
      anchorPrompt: `Consistent primary character and outfit reference from cut ${index + 1}: ${subjectText}; keep identical proportions and hair silhouette across cuts.`,
      usageHintKo: panel.foregroundSrc
        ? `컷 ${index + 1}의 전경 이미지(캐릭터 레이어)를 Flow Ingredients 캐릭터 슬롯에 등록하세요.`
        : `컷 ${index + 1} 원본 이미지를 Flow Ingredients 캐릭터 슬롯에 첨부하세요.`,
    });
  }

  const synopsis = cleanSingleLine(project.synopsis, 140);
  if (synopsis || project.panels.length >= 2) {
    const worldPanel = project.panels[1] ?? project.panels[0];
    ingredients.push({
      id: "environment-anchor",
      kind: "environment",
      label: `배경·세계관 앵커 · ${title}`,
      sourcePanelId: worldPanel?.id ?? null,
      hasEmbeddedReferenceImage: Boolean(worldPanel?.src),
      anchorPrompt: `Consistent world environment for "${title}": ${synopsis || `${styleLabel} webtoon backdrop with coherent architectural depth and lighting`}${atelierLockSuffix}.`,
      usageHintKo: "배경 분위기가 잘 드러난 컷을 환경 재료 슬롯에 함께 넣으면 샷 전환 시 공간이 튀지 않아요.",
    });
  }

  return ingredients;
}

function resolveShotRole(index: number, total: number): GoogleFlowShotRole {
  if (index === 0) return "opening-hook";
  if (index === total - 1 && total > 1) return "closing-beat";
  if (total >= 3 && index === total - 2) return "climax";
  return "development";
}

function buildCreditTierGuidance(
  shots: readonly GoogleFlowShot[], modelPreset: GoogleFlowModelPreset, balance: number | null | undefined,
): { estimatedCredits: number | null; guidance: GoogleFlowCreditTierGuidance } {
  const estimatedCredits = shots.every((shot) => shot.estimatedCredits !== null)
    ? shots.reduce((sum, shot) => sum + (shot.estimatedCredits ?? 0), 0) : null;
  const availableVideoCredits = normalizeFlowBalance(balance);
  const withinBudget = estimatedCredits !== null && availableVideoCredits !== null
    ? estimatedCredits <= availableVideoCredits : null;
  const remainingVideoCredits = estimatedCredits !== null && availableVideoCredits !== null
    ? Math.max(0, availableVideoCredits - estimatedCredits) : null;
  const shortfall = estimatedCredits !== null && availableVideoCredits !== null
    ? Math.max(0, estimatedCredits - availableVideoCredits) : null;
  return {
    estimatedCredits,
    guidance: {
      accountVerified: false, balanceSource: availableVideoCredits === null ? "unconfirmed" : "user-entered",
      availableVideoCredits, remainingVideoCredits, withinBudget, modelLabel: MODEL_PRESET_META[modelPreset].label,
      summaryKo: !shots.length ? "컷 추가 전" : estimatedCredits === null ? "생성 조건 확인 필요"
        : availableVideoCredits === null ? "잔액 확인 필요" : withinBudget ? "입력한 영상 잔액 이내" : `입력한 잔액보다 ${shortfall}크레딧 많음`,
      summaryEn: !shots.length ? "Add a panel" : estimatedCredits === null ? "Check generation settings"
        : availableVideoCredits === null ? "Check remaining balance" : withinBudget ? "Within entered video balance" : `${shortfall} credits above entered balance`,
      recommendationKo: estimatedCredits === null
        ? "구독과 장면 길이, 화면 비율을 확인하세요. Omni는 3~10초(구독자는 최대 15초), Lite 참고 이미지 영상은 8초이며 16:9·9:16을 지원해요."
        : "표준 우선순위·출력 1개 기준 예상이에요. 짧은 컷은 생성 후 잘라 쓰며, 생성 전에 Flow 설정의 실제 비용과 무료·구독 잔액을 확인하세요. 이미지와 음악은 별도 한도예요.",
      recommendationEn: estimatedCredits === null
        ? "Check your plan, shot duration and aspect ratio. Omni supports 3–10s (up to 15s with a subscription); Lite reference videos are 8s. Use 16:9 or 9:16."
        : "Estimate for one standard-priority output per shot. Trim shorter cuts after generation. Check the Flow balance and cost before generating. Image and music allowances are separate.",
    },
  };
}

export function formatGoogleFlowClipboardScript(
  pack: Omit<GoogleFlowProductionPack, "clipboardPromptText">,
): string {
  const styleLabel = PROMO_STYLE_LABELS[pack.style];
  const hookInfo = HOOK_DIRECTIVES[pack.hookArchetype];
  const presetMeta = MODEL_PRESET_META[pack.modelPreset];
  const lines: string[] = [
    `=== TOONSTUDIO -> GOOGLE FLOW SCENE BUILDER PACK ===`,
    `Project: ${pack.generatedFromTitle}`,
    `Target: Google Flow (${presetMeta.promptEngineLabel}) | ${pack.flowUrl} (Labs: ${pack.fallbackFlowUrl})`,
    `Models: ${pack.models.join(" · ")}`,
    `Format: Aspect ${pack.aspectRatio} | Total ${pack.totalSeconds}s | Style: ${styleLabel} (${pack.style})`,
    `Atelier Art Direction Lock: ${pack.atelierArtDirectionLocked ? "ON (Warm sunlit paper light, pine green, oak wood, clean ink; zero purple/cyan neon or watermark)" : "OFF (Project style only)"}`,
    `Hook Archetype: ${hookInfo.labelKo}`,
    `Credit Estimate: ${pack.estimatedCredits === null ? "unconfirmed" : `~${pack.estimatedCredits} credits`} (${pack.creditTierGuidance.summaryKo}) | Plan only; free or included credits. Check the Flow balance and cost before generating.`,
    `Cost assumptions: ${pack.costAssumptions.priority} priority; outputCount=${pack.costAssumptions.outputCountPerShot} per shot. These settings are not verified in Flow.`,
    "Before generating, check the model, resolution, duration, priority, output count and displayed total cost in Flow. Multiple outputs or changed settings require a new estimate.",
    `Workflow: Prepare reference stills (Nano Banana 3, separate image quota) -> Generate motion (${presetMeta.label}) -> Trim and add captions in ToonStudio`,
    "",
    `[INGREDIENTS ANCHORS (${pack.ingredients.length})]`,
    ...pack.ingredients.map(
      (item, idx) =>
        `${idx + 1}. [${item.id}] (${item.kind}) ${item.label}\n   Anchor: ${item.anchorPrompt}`,
    ),
    "",
  ];

  if (pack.shots.length === 0) {
    lines.push(
      `[SHOTS (0)]`,
      `아직 추가된 웹툰 컷이 없어요. 툰스튜디오에서 컷을 1개 이상 추가하면 컷별 영상 프롬프트가 자동으로 생성돼요.`,
      `Ending Card CTA (last ${PROMO_ENDING_SECONDS}s in ToonStudio): ${pack.endingCta || "(미입력)"}`,
    );
    return lines.join("\n");
  }

  lines.push(`[SCENE BUILDER SHOTS (${pack.shots.length})]`);
  for (const shot of pack.shots) {
    lines.push(
      `Shot ${shot.shotNumber} (edit ${shot.startSec.toFixed(2)}s - ${(shot.startSec + shot.durationSec).toFixed(2)}s | generate ${shot.generationSeconds === null ? "settings required" : `${shot.generationSeconds}s`} | ${shot.estimatedCredits === null ? "cost unconfirmed" : `~${shot.estimatedCredits} credits`})`,
      `- Role: ${shot.hookRole} | Ingredients: ${shot.ingredientIds.join(", ")}`,
      `- Generation settings: ${shot.priority} priority; outputCount=${shot.outputCount}. Verify these in Flow before generating.`,
      `- Camera: ${shot.cameraDirection}`,
      `- Video Prompt: ${shot.videoPrompt}`,
      `- ToonStudio Subtitle Overlay (do not burn into video): ${shot.caption || "(자막 없음)"}`,
      "",
    );
  }

  lines.push(
    `[ENDING CARD & CAPTION HANDOFF]`,
    `Final ${PROMO_ENDING_SECONDS}s CTA (overlay in ToonStudio): ${pack.endingCta || "지금 첫 화를 만나보세요"}`,
    `After rendering in Google Flow, download .mp4/.webm and import it back into ToonStudio to pair SRT/VTT captions.`,
  );

  return lines.join("\n");
}

export function buildGoogleFlowProductionPack(
  project: PromoProject,
  options: GoogleFlowProductionPackOptions = {},
): GoogleFlowProductionPack {
  const hookArchetype: PromoHookArchetypeId = options.hookArchetype ?? "cliffhanger-0to3s";
  const modelPreset: GoogleFlowModelPreset = options.modelPreset && isFlowVideoPreset(options.modelPreset) ? options.modelPreset : "omni-flash-720p";
  const applyAtelierArtDirectionLock = options.applyAtelierArtDirectionLock ?? true;
  const generatedFromTitle = cleanSingleLine(project.title || "나의 웹툰", 80);
  const endingCta = cleanSingleLine(project.cta || "", 80);
  const ingredients = buildIngredients(project, applyAtelierArtDirectionLock);
  const ingredientIdList = ingredients.map((item) => item.id);
  const scenes = safeResolveTimeline(project);
  const styleDirective = STYLE_VISUAL_DIRECTIVES[project.style];
  const hookCue = HOOK_DIRECTIVES[hookArchetype].promptCue;

  const shots: GoogleFlowShot[] = scenes.map((scene, index) => {
    const panel = scene.panel;
    const startSec = roundSeconds(scene.from / PROMO_FPS);
    const durationSec = roundSeconds(scene.duration / PROMO_FPS);
    const estimate = estimateFlowVideoCredits(modelPreset, durationSec, options.subscriptionPlan, project.ratio);
    const hookRole = resolveShotRole(index, scenes.length);
    const cameraDirection = panel.camera
      ? describeCustomCamera(panel.camera)
      : `${MOTION_CAMERA_DIRECTIONS[panel.motion]} (${PROMO_MOTION_LABELS[panel.motion]})`;
    const transitionNote = TRANSITION_NOTES[panel.transition ?? "fade"];
    const effectNote = EFFECT_NOTES[panel.effect ?? "none"];
    const visualSubject = cleanSingleLine(panel.description || panel.caption || `${generatedFromTitle} scene ${index + 1}`, 220);
    const caption = cleanSingleLine(panel.caption || "", 120);
    const shotIngredientIds = ingredientIdList.filter(
      (id) => id === "style-anchor" || id === "environment-anchor" || id.startsWith("character-"),
    );

    const promptSegments = [
      `[${project.ratio} Webtoon Trailer Shot ${index + 1}/${scenes.length}; edit duration ${durationSec.toFixed(1)}s; generation ${estimate ? `${estimate.generationSeconds}s` : "settings required"}]`,
      `Subject & Action: ${visualSubject}.`,
      hookRole === "opening-hook" ? `Opening Hook Direction: ${hookCue}.` : null,
      `Camera Movement: ${cameraDirection}.`,
      `Visual Style & Continuity: ${styleDirective}; lock character likeness and palette to Ingredients (${shotIngredientIds.join(", ")}).`,
      applyAtelierArtDirectionLock ? `Atelier Art Direction Lock: ${ATELIER_ART_DIRECTION_LOCK}.` : null,
      panel.effect && panel.effect !== "none" ? `Atmosphere VFX: ${effectNote}.` : null,
      `Cut Rhythm: ${transitionNote}.`,
      `Clean frame rule: zero burned-in subtitles, watermarks, or speech-bubble gibberish (captions overlaid in ToonStudio).`,
    ].filter((segment): segment is string => Boolean(segment));

    return {
      shotNumber: index + 1, panelId: panel.id, startSec, durationSec, aspectRatio: project.ratio,
      caption, description: cleanSingleLine(panel.description || "", 240), motion: panel.motion,
      cameraDirection, transitionNote, effectNote, hookRole, ingredientIds: shotIngredientIds,
      videoPrompt: promptSegments.join(" "), generationSeconds: estimate?.generationSeconds ?? null, estimatedCredits: estimate?.credits ?? null,
      outputCount: 1, priority: "standard",
    };
  });

  const { estimatedCredits, guidance } = buildCreditTierGuidance(shots, modelPreset, options.remainingVideoCredits);

  const packWithoutClipboard: Omit<GoogleFlowProductionPack, "clipboardPromptText"> = {
    version: 1, targetTool: "google-flow", models: [...GOOGLE_FLOW_MODELS],
    flowUrl: GOOGLE_FLOW_URL, fallbackFlowUrl: GOOGLE_FLOW_LABS_URL,
    generatedFromTitle, style: project.style, hookArchetype, modelPreset,
    atelierArtDirectionLocked: applyAtelierArtDirectionLock,
    aspectRatio: project.ratio, totalSeconds: project.seconds, endingCta,
    estimatedCredits, creditTierGuidance: guidance, executionMode: "plan-only", spendScope: "free-or-included",
    costAssumptions: { outputCountPerShot: 1, priority: "standard", settingsVerified: false },
    ingredients, shots,
  };

  return { ...packWithoutClipboard, clipboardPromptText: formatGoogleFlowClipboardScript(packWithoutClipboard) };
}

function stripControlCharacters(value: string): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) out += char;
  }
  return out;
}

export function sanitizeGoogleFlowFilename(rawName: string, fallbackExt: ".mp4" | ".webm" = ".mp4"): string {
  const withoutPaths = rawName.replaceAll("\\", "/").split("/").pop() ?? "";
  const cleaned = stripControlCharacters(withoutPaths)
    .replace(/[<>:"/\\|?*]/gu, "-").replace(/\s+/gu, "-").replace(/-+/gu, "-").trim();

  const extMatch = /\.(mp4|webm)$/iu.exec(cleaned);
  const matchedExt = extMatch?.[1];
  const ext = matchedExt ? `.${matchedExt.toLowerCase()}` : fallbackExt;
  const stemRaw = extMatch ? cleaned.slice(0, -extMatch[0].length) : cleaned;
  const stem = stemRaw.replace(/^\.+/, "").replace(/^[.\-_]+|[.\-_]+$/gu, "").slice(0, 96) || "google-flow-clip";
  return `${stem}${ext}`;
}

export function validateGoogleFlowVideoFile(file: Pick<File, "name" | "type" | "size">): GoogleFlowVideoValidationResult {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, reason: "빈 영상 파일은 불러올 수 없어요. Google Flow에서 렌더링이 끝난 파일을 골라 주세요." };
  }
  if (file.size > GOOGLE_FLOW_MAX_VIDEO_BYTES) {
    return { ok: false, reason: "Flow 영상은 120MB 이하만 불러올 수 있어요. 용량을 줄이거나 컷 단위로 나눠 저장해 주세요." };
  }
  const baseMime = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (baseMime !== "video/mp4" && baseMime !== "video/webm") {
    return { ok: false, reason: "MP4(video/mp4) 또는 WebM(video/webm) 영상 파일만 불러올 수 있어요." };
  }
  const rawLeaf = file.name.replaceAll("\\", "/").split("/").pop() ?? "";
  const extMatch = /\.([a-z0-9]+)$/iu.exec(rawLeaf.trim());
  const rawExt = extMatch?.[1] ? `.${extMatch[1].toLowerCase()}` : "";
  const expectedExt: ".mp4" | ".webm" = baseMime === "video/mp4" ? ".mp4" : ".webm";
  if (rawExt !== expectedExt) {
    return { ok: false, reason: `파일 확장자(${rawExt || "없음"})가 영상 형식(${baseMime})과 맞지 않아요. ${expectedExt} 파일을 선택해 주세요.` };
  }
  return { ok: true, mime: baseMime, sizeBytes: file.size, name: sanitizeGoogleFlowFilename(file.name, expectedExt) };
}

export function formatGoogleFlowBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}

export function buildGoogleFlowCaptionPairing(
  project: PromoProject,
  clipName: string,
  clipDurationSec: number | null,
): GoogleFlowCaptionPairingSummary {
  const safeName = sanitizeGoogleFlowFilename(clipName, clipName.toLowerCase().endsWith(".webm") ? ".webm" : ".mp4");
  const stem = safeName.replace(/\.(mp4|webm)$/iu, "");
  const entries = promoCaptionEntries(project);
  const srtContent = promoSrt(project);
  const vttContent = promoVtt(project);
  const normalizedClipDuration =
    clipDurationSec !== null && Number.isFinite(clipDurationSec) && clipDurationSec > 0 ? roundSeconds(clipDurationSec) : null;
  const durationDeltaSec = normalizedClipDuration !== null ? roundSeconds(normalizedClipDuration - project.seconds) : null;

  let alignmentNoteKo: string;
  if (entries.length === 0) {
    alignmentNoteKo = "아직 자막이 없어요. 컷 자막이나 안내 문구를 적으면 Flow 영상용 SRT·VTT를 바로 묶을 수 있어요.";
  } else if (durationDeltaSec === null) {
    alignmentNoteKo = `현재 자막 ${entries.length}줄(${project.seconds}초 기준)을 Flow 영상과 나란히 저장할 준비가 됐어요.`;
  } else if (Math.abs(durationDeltaSec) <= 1.0) {
    alignmentNoteKo = `영상 길이(${normalizedClipDuration?.toFixed(1)}초)와 툰스튜디오 자막 타임라인(${project.seconds}초)이 거의 일치해요.`;
  } else {
    const direction = durationDeltaSec > 0 ? "길어요" : "짧아요";
    alignmentNoteKo = `Flow 영상(${normalizedClipDuration?.toFixed(1)}초)이 현재 설정(${project.seconds}초)보다 ${Math.abs(durationDeltaSec).toFixed(1)}초 ${direction}. 필요하면 전체 길이를 맞춰 자막 타이밍을 다듬으세요.`;
  }

  return {
    captionCount: entries.length, srtFilename: `${stem}-captions.srt`, vttFilename: `${stem}-captions.vtt`,
    srtContent, vttContent, projectSeconds: project.seconds,
    clipDurationSec: normalizedClipDuration, durationDeltaSec, alignmentNoteKo,
  };
}

export function buildGoogleFlowKeyframePanel(options: {
  clipName: string; mime: GoogleFlowVideoMime; timeSec: number; src?: string;
  existingPanelCount: number; width?: number | null; height?: number | null;
}): PromoPanel {
  let validatedSrc = GOOGLE_FLOW_FALLBACK_KEYFRAME_PNG;
  if (options.src) {
    try { validatedSrc = promoDataUrl(options.src, "image"); }
    catch { validatedSrc = GOOGLE_FLOW_FALLBACK_KEYFRAME_PNG; }
  }
  const safeTime = Number.isFinite(options.timeSec) && options.timeSec >= 0 ? options.timeSec : 0;
  const safeName = sanitizeGoogleFlowFilename(options.clipName, options.mime === "video/webm" ? ".webm" : ".mp4");
  const dimText =
    options.width && options.height && options.width > 0 && options.height > 0
      ? ` · ${Math.round(options.width)}x${Math.round(options.height)}`
      : "";
  const description = cleanSingleLine(`Google Flow 렌더 클립(${safeName}${dimText}) ${safeTime.toFixed(1)}초 구간 대표 프레임`, 500);
  const caption = cleanSingleLine(`Flow 장면 ${options.existingPanelCount + 1}`, 120);
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}-${options.existingPanelCount + 1}`;

  return {
    id: `flow-${suffix}`, src: validatedSrc, description, caption,
    motion: "push-in", fit: "cover", weight: 1, transition: "dissolve", effect: "none",
  };
}
