import { ATELIER_ART_DIRECTION_LOCK, GOOGLE_FLOW_URL } from "./google-flow-bridge";
import type { FlowBudgetPlan } from "./video-credit-budget";
import {
  PROMO_ENDING_SECONDS, PROMO_STYLE_LABELS,
  type PromoProject, type PromoRatio, type PromoSeconds, type PromoStyle,
} from "./promo-model";
import type { PromoHookArchetypeId } from "./studio-promo-csv";

export const GOOGLE_FLOW_REFERENCE_PACK_FILENAME = "toonstudio-flow-references.json";
export const GOOGLE_FLOW_MUSIC_URL = "https://www.flowmusic.app/";

export function buildFlowBudgetText(plan: FlowBudgetPlan, projectTitle: string): string {
  const display = (value: number | null) => value === null ? "확인 필요" : String(value);
  return [
    `ToonStudio 제작 계획 · ${cleanLine(projectTitle || "나의 웹툰", 60)}`,
    "무료·구독 혜택만 사용 · 이 계획은 생성·결제·계정 인증을 실행하지 않습니다.",
    `계정 요금제(직접 선택): ${plan.account.plan}`,
    `영상 잔여 크레딧(직접 입력): ${display(plan.availableVideoCredits)}`,
    `8초·표준 우선순위·출력 1개 기준: 배분 ${display(plan.allocatedVideoCredits)}cr / 미배분 ${display(plan.remainingVideoCredits)}cr`,
    ...plan.items.map((item) => `- ${item.label}: ${display(item.units)}회 · ${display(item.allocatedCredits)}cr`),
    `Nano Banana 3 이미지: 영상 크레딧 0 · 입력한 일일 잔여 횟수 ${display(plan.images.remainingGenerations)}`,
    `Flow Music: 별도 잔여 크레딧 ${display(plan.music.remainingCredits)} · 트랙별 비용은 서비스에서 확인`,
    "영상·이미지·음악의 잔액은 서로 합산하지 않습니다. 실제 설정 비용이 잔액을 넘으면 생성을 멈추세요.",
  ].join("\n");
}

export type GoogleFlowReferenceSlotKind = "subject" | "scene" | "style";
export interface GoogleFlowReferenceSlot {
  readonly kind: GoogleFlowReferenceSlotKind; readonly labelKo: string; readonly labelEn: string;
  readonly sourcePanelId: string | null; readonly hasReferenceImage: boolean;
  readonly prompt: string; readonly usageHintKo: string; readonly usageHintEn: string;
}

export interface GoogleFlowDirectCommands {
  readonly imageSlashCommand: string;
  readonly animateSlashCommand: string;
  readonly center9x16SafeZoneApplied: boolean;
  readonly checklistReminderKo: string;
  readonly checklistReminderEn: string;
}

export interface GoogleFlowReferencePack {
  readonly version: 1; readonly targetTool: "google-flow"; readonly flowUrl: typeof GOOGLE_FLOW_URL;
  readonly exportFilename: typeof GOOGLE_FLOW_REFERENCE_PACK_FILENAME; readonly generatedFromTitle: string;
  readonly aspectRatio: PromoRatio; readonly style: PromoStyle; readonly atelierArtDirectionLocked: boolean;
  readonly executionMode: "plan-only"; readonly slots: readonly [GoogleFlowReferenceSlot, GoogleFlowReferenceSlot, GoogleFlowReferenceSlot];
  readonly directCommands: GoogleFlowDirectCommands;
  readonly clipboardText: string; readonly exportJson: string;
}

export interface GoogleFlowMusicArcSegment {
  readonly stage: "intro" | "climax" | "outro"; readonly labelKo: string; readonly labelEn: string;
  readonly startSec: number; readonly endSec: number; readonly energyPct: number; readonly cueKo: string; readonly cueEn: string;
}

export interface GoogleFlowMusicPack {
  readonly version: 1; readonly targetTool: "google-flow-music"; readonly musicUrl: string; readonly generatedFromTitle: string;
  readonly style: PromoStyle; readonly styleLabelKo: string; readonly durationSeconds: PromoSeconds; readonly panelCount: number;
  readonly bpmRange: { readonly min: number; readonly max: number; readonly label: string };
  readonly instrumentsKo: readonly string[]; readonly instrumentsEn: readonly string[];
  readonly arcSegments: readonly [GoogleFlowMusicArcSegment, GoogleFlowMusicArcSegment, GoogleFlowMusicArcSegment];
  readonly hasVoiceoverHeadroom: boolean; readonly estimatedCredits: null; readonly creditPool: "flow-music"; readonly executionMode: "plan-only";
  readonly musicPrompt: string; readonly clipboardText: string;
}

const REFERENCE_STYLE_DIRECTIVES: Record<PromoStyle, { sceneTone: string; styleTone: string }> = {
  cinematic: { sceneTone: "dramatic sunlit architectural framing with deep atmospheric depth", styleTone: "Korean webtoon cinema cel-shading, crisp ink linework, warm rim light" },
  romance: { sceneTone: "soft golden-hour window light with gentle bokeh and serene interiors", styleTone: "Korean romance manhwa illustration, delicate ink strokes, pastel daylight bloom" },
  action: { sceneTone: "high-contrast kinetic stage with bold directional key lighting and clear silhouette", styleTone: "Korean action webtoon ink style, sharp dynamic line weight, crisp shadows" },
  mystery: { sceneTone: "quiet architectural corridors with cool twilight shafts and restrained shadow depth", styleTone: "Korean mystery webtoon art, clean ink contours, moody atmospheric contrast" },
};

const MUSIC_STYLE_PROFILES: Record<PromoStyle, {
  bpmMin: number; bpmMax: number; moodEn: string; instrumentsKo: readonly string[]; instrumentsEn: readonly string[];
}> = {
  cinematic: { bpmMin: 86, bpmMax: 104, moodEn: "warm cinematic orchestral drama with clear emotional rise", instrumentsKo: ["펠트 피아노", "솔로 첼로", "부드러운 현악 앙상블", "팀파니 크레센도"], instrumentsEn: ["felt piano", "solo cello", "warm string ensemble", "soft timpani swell"] },
  romance: { bpmMin: 74, bpmMax: 92, moodEn: "tender intimate romance with sunlit acoustic warmth", instrumentsKo: ["나일론 어쿠스틱 기타", "업라이트 피아노", "현악 4중주", "브러시 드럼"], instrumentsEn: ["nylon acoustic guitar", "upright piano", "airy string quartet", "light brushed snare"] },
  action: { bpmMin: 124, bpmMax: 142, moodEn: "kinetic modern webtoon action trailer with crisp rhythmic drive", instrumentsKo: ["타격감 있는 타악기", "스타카토 현악", "일렉트릭 기타 리프", "서브 베이스 드롭"], instrumentsEn: ["punchy hybrid percussion", "staccato strings", "tight rhythm guitar stabs", "clean sub-bass drop"] },
  mystery: { bpmMin: 68, bpmMax: 84, moodEn: "restrained noir suspense with subtle investigative pulse", instrumentsKo: ["뮤트 피아노", "콘트라베이스 피치카토", "미니멀 틱 퍼커션", "저역 앰비언트 패드"], instrumentsEn: ["muted felt piano", "contrabass pizzicato", "minimal ticking percussion", "low atmospheric pad"] },
};

function cleanLine(value: string, maxChars: number): string {
  const collapsed = value.replace(/\s+/gu, " ").trim();
  return collapsed.length <= maxChars ? collapsed : `${collapsed.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export function buildGoogleFlowReferencePack(
  project: PromoProject,
  options: {
    readonly applyAtelierArtDirectionLock?: boolean;
    readonly includeCenter9x16SafeZone?: boolean;
  } = {},
): GoogleFlowReferencePack {
  const applyLock = options.applyAtelierArtDirectionLock ?? true;
  const center9x16SafeZoneApplied = options.includeCenter9x16SafeZone ?? (project.ratio === "16:9");
  const title = cleanLine(project.title || "나의 웹툰", 80);
  const styleLabel = PROMO_STYLE_LABELS[project.style];
  const styleProfile = REFERENCE_STYLE_DIRECTIVES[project.style];
  const subjectPanel = project.panels.find((panel) => Boolean(panel.foregroundSrc)) ?? project.panels[0];
  const scenePanel = project.panels[1] ?? project.panels[0];
  const subjectName = cleanLine(project.voiceStudio?.speakers[0]?.name || `${title} protagonist`, 40);
  const subjectDetail = cleanLine(subjectPanel?.description || subjectPanel?.caption || `expressive Korean webtoon lead character for ${title}`, 160);
  const sceneDetail = cleanLine(project.synopsis || scenePanel?.description || `${title} signature story setting`, 180);
  const effectCue = scenePanel?.effect && scenePanel.effect !== "none" ? `, subtle ${scenePanel.effect} atmosphere` : "";
  const brandColor = project.presentation?.brandColor ?? "#366857";
  const brandText = cleanLine(project.presentation?.brandText ?? "", 40);
  const lockText = applyLock ? `; ${ATELIER_ART_DIRECTION_LOCK}` : "";

  const slots: readonly [GoogleFlowReferenceSlot, GoogleFlowReferenceSlot, GoogleFlowReferenceSlot] = [
    {
      kind: "subject", labelKo: "1. 주인공 (Subject)", labelEn: "1. Subject",
      sourcePanelId: subjectPanel?.id ?? null, hasReferenceImage: Boolean(subjectPanel?.foregroundSrc || subjectPanel?.src),
      prompt: `Lead character "${subjectName}" (${subjectDetail}); keep consistent facial proportion, hairstyle silhouette, and outfit details, clean background separation.`,
      usageHintKo: subjectPanel?.foregroundSrc
        ? "투명 전경 캐릭터 컷을 Flow의 인물 참고 이미지에 올리면 얼굴·복장 일관성이 높아져요."
        : "주인공이 선명한 대표 컷을 크롭해 Flow의 인물 참고 이미지에 넣어 주세요.",
      usageHintEn: "Use the clearest character cut as a reference in Flow.",
    },
    {
      kind: "scene", labelKo: "2. 배경·조명 (Scene)", labelEn: "2. Scene",
      sourcePanelId: scenePanel?.id ?? null, hasReferenceImage: Boolean(scenePanel?.src),
      prompt: `Story setting for "${title}": ${sceneDetail}; ${styleProfile.sceneTone}${effectCue}; framed cleanly for ${project.ratio} webtoon composition.`,
      usageHintKo: "작품 공간과 시간대가 잘 드러나는 배경 컷을 Flow의 배경 참고 이미지에 넣으세요.",
      usageHintEn: "Use an establishing background panel as a reference in Flow.",
    },
    {
      kind: "style", labelKo: `3. 화풍·아틀리에 톤 (Style · ${styleLabel})`, labelEn: `3. Style (${project.style})`,
      sourcePanelId: project.panels[0]?.id ?? null, hasReferenceImage: Boolean(project.panels[0]?.src),
      prompt: `${styleProfile.styleTone}; accent palette ${brandColor}${brandText ? `, editorial mood "${brandText}"` : ""}; zero burned-in text or watermarks${lockText}.`,
      usageHintKo: "대표 채색 컷 1장을 Flow의 화풍 참고 이미지에 고정하면 표지·변주 컷의 색감이 일정하게 유지돼요.",
      usageHintEn: "Use one colored key panel as a style reference in Flow to keep the palette and ink tone consistent.",
    },
  ];

  const safeZoneImageClause = center9x16SafeZoneApplied
    ? " Engineered with a strict center 9:16 vertical crop safe zone: place character face, hands, tools, and key panel cleanly inside the central 31.640625%-width safe zone, leaving outer left and right side wings to expendable studio or environment atmosphere only."
    : ` Clean ${project.ratio} framing with clear subject separation.`;
  const imageSlashCommand =
    `/image ${project.ratio} Korean webtoon keyframe for "${title}": lead "${subjectName}" (${subjectDetail}); setting ${sceneDetail}; ${styleProfile.sceneTone}${effectCue}; ${styleProfile.styleTone}; accent palette ${brandColor}${brandText ? `, editorial mood "${brandText}"` : ""}${lockText}.${safeZoneImageClause} Strictly zero text, zero letters, zero numbers, zero logos, zero watermarks, zero speech bubbles.`;

  const cameraPace = subjectPanel?.motion === "still"
    ? "locked rectilinear camera preserving straight perspective edges"
    : "locked or slow rectilinear camera movement preserving straight geometry and perspective";
  const safeZoneAnimateClause = center9x16SafeZoneApplied
    ? " Keep face, hands, tools, and the key panel inside the central 31.640625%-width 9:16 vertical crop safe zone through the final frame."
    : "";
  const animateSlashCommand =
    `/animate Single-action start-frame image animation for "${title}" (${subjectName}): execute one calm, focused action matching "${subjectDetail}" and settle cleanly. Keep tools and five fingers strictly rigid with natural anatomy; use a ${cameraPace}; maintain zero line swimming on ink contours and zero hallucinated text, letters, numbers, logos, or watermarks.${applyLock ? " Preserve warm sunlit atelier paper light, pine green, and oak wood continuity." : ""}${safeZoneAnimateClause}`;

  const directCommands: GoogleFlowDirectCommands = {
    imageSlashCommand,
    animateSlashCommand,
    center9x16SafeZoneApplied,
    checklistReminderKo:
      "생성 전 Flow 설정에서 워터마크 표시를 끄고, Nano Banana 3의 0크레딧 표시와 일일 이미지 잔여 한도를 확인하세요. 영상 생성 전에는 표준 우선순위·출력 1개 기준의 실제 표시 비용과 무료·구독 잔액을 대조하세요.",
    checklistReminderEn:
      "Before generating in Flow, confirm the watermark toggle is OFF and verify Nano Banana 3's 0-credit display plus your remaining daily image quota. Before video generation, check standard priority, output count (1), displayed cost, and your free or included balance.",
  };

  const clipboardText = [
    `=== TOONSTUDIO -> GOOGLE FLOW REFERENCE PACK ===`,
    `Project: ${title} | Aspect: ${project.ratio} | Style: ${styleLabel} (${project.style})`,
    `Flow URL: ${GOOGLE_FLOW_URL} | Reference prompts only. Image daily quotas are separate from video credits.`,
    "", ...slots.map((slot) => `[${slot.kind.toUpperCase()}] ${slot.labelKo}\n${slot.prompt}`),
  ].join("\n");

  const exportJson = JSON.stringify({
    version: 1, targetTool: "google-flow", flowUrl: GOOGLE_FLOW_URL, generatedFromTitle: title,
    aspectRatio: project.ratio, style: project.style, atelierArtDirectionLocked: applyLock, executionMode: "plan-only",
    slots: slots.map(({ kind, labelKo, sourcePanelId, hasReferenceImage, prompt }) => ({ kind, labelKo, sourcePanelId, hasReferenceImage, prompt })),
    directCommands,
  }, null, 2);

  return {
    version: 1, targetTool: "google-flow", flowUrl: GOOGLE_FLOW_URL, exportFilename: GOOGLE_FLOW_REFERENCE_PACK_FILENAME,
    generatedFromTitle: title, aspectRatio: project.ratio, style: project.style, atelierArtDirectionLocked: applyLock,
    executionMode: "plan-only", slots, directCommands, clipboardText, exportJson,
  };
}

export function buildGoogleFlowMusicPack(
  project: PromoProject, options: { readonly hookArchetype?: PromoHookArchetypeId } = {},
): GoogleFlowMusicPack {
  const title = cleanLine(project.title || "나의 웹툰", 80);
  const styleLabelKo = PROMO_STYLE_LABELS[project.style];
  const profile = MUSIC_STYLE_PROFILES[project.style];
  const paceShift = project.seconds <= 10 ? 4 : project.seconds >= 60 ? -4 : 0;
  const bpmMin = Math.max(56, profile.bpmMin + paceShift);
  const bpmMax = Math.max(bpmMin + 8, profile.bpmMax + paceShift);
  const bodySec = Math.max(4, project.seconds - PROMO_ENDING_SECONDS);
  const introEnd = Math.round(bodySec * 0.35 * 10) / 10;
  const hasVoiceoverHeadroom = Boolean(project.voiceover || (project.voiceStudio?.clips.length ?? 0) > 0);
  const hookNote = options.hookArchetype === "action-beat-drop"
    ? "sharp rhythmic beat drop at the opening cut"
    : options.hookArchetype === "character-voice-tease"
      ? "spacious subdued bed leaving room for lead dialogue"
      : "memorable motif hook in the first 2 seconds";

  const arcSegments: readonly [GoogleFlowMusicArcSegment, GoogleFlowMusicArcSegment, GoogleFlowMusicArcSegment] = [
    { stage: "intro", labelKo: "도입", labelEn: "Intro", startSec: 0, endSec: introEnd, energyPct: 42, cueKo: `${profile.instrumentsKo[0]} 중심으로 시선을 잡는 짧은 도입부`, cueEn: `focused opening led by ${profile.instrumentsEn[0]} (${hookNote})` },
    { stage: "climax", labelKo: "고조", labelEn: "Build & Climax", startSec: introEnd, endSec: bodySec, energyPct: 88, cueKo: `${Math.max(1, project.panels.length)}컷 전개에 맞춰 ${profile.instrumentsKo.slice(1, 3).join("·")} 레이어 확장`, cueEn: `escalate across ${Math.max(1, project.panels.length)} cuts with ${profile.instrumentsEn.slice(1).join(", ")}` },
    { stage: "outro", labelKo: "마무리", labelEn: "Outro", startSec: bodySec, endSec: project.seconds, energyPct: 35, cueKo: `마지막 ${PROMO_ENDING_SECONDS}초 CTA 엔딩 카드에 맞춰 잔향 정리`, cueEn: `clean resolving tail over the final ${PROMO_ENDING_SECONDS}s CTA end card` },
  ];

  const headroomClause = hasVoiceoverHeadroom
    ? " Keep clean mid-range headroom (300Hz-2.5kHz) for Korean voiceover clarity."
    : " Keep mix clean and broadcast-ready without vocals or lyrics.";
  const musicPrompt = `Instrumental Korean webtoon trailer BGM for "${title}", ${project.seconds}s total (${Math.max(1, project.panels.length)} cuts), ${bpmMin}-${bpmMax} BPM, ${profile.moodEn}. Instrumentation: ${profile.instrumentsEn.join(", ")}. Dynamic arc: 0.0s-${introEnd.toFixed(1)}s ${arcSegments[0].cueEn}; ${introEnd.toFixed(1)}s-${bodySec.toFixed(1)}s ${arcSegments[1].cueEn}; ${bodySec.toFixed(1)}s-${project.seconds.toFixed(1)}s ${arcSegments[2].cueEn}.${headroomClause}`;
  const clipboardText = [
    `=== TOONSTUDIO -> GOOGLE FLOW MUSIC BGM PACK ===`,
    `Project: ${title} | Style: ${styleLabelKo} (${project.style}) | Duration: ${project.seconds}s | Cuts: ${project.panels.length}`,
    `Tempo: ${bpmMin}-${bpmMax} BPM | Separate Flow Music credits; track cost unconfirmed. ${GOOGLE_FLOW_MUSIC_URL}`,
    `Instruments: ${profile.instrumentsKo.join(", ")}`,
    `Arc: ${arcSegments.map((seg) => `${seg.labelKo}(${seg.startSec.toFixed(1)}-${seg.endSec.toFixed(1)}s)`).join(" -> ")}`,
    "", musicPrompt,
  ].join("\n");

  return {
    version: 1, targetTool: "google-flow-music", musicUrl: GOOGLE_FLOW_MUSIC_URL, generatedFromTitle: title,
    style: project.style, styleLabelKo, durationSeconds: project.seconds, panelCount: project.panels.length,
    bpmRange: { min: bpmMin, max: bpmMax, label: `${bpmMin}–${bpmMax} BPM` },
    instrumentsKo: profile.instrumentsKo, instrumentsEn: profile.instrumentsEn, arcSegments,
    hasVoiceoverHeadroom, estimatedCredits: null, creditPool: "flow-music", executionMode: "plan-only",
    musicPrompt, clipboardText,
  };
}
