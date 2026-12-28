/**
 * 드라마 · 외부 영상 툴(Premiere / DaVinci / Blender / Remotion) 무손실 인계 ZIP 번들러.
 * script/screenplay.fountain·dialogue-lines.csv, shotlist/shotlist.csv·json(compileProductionShotList·exportShotListToCsv 재사용),
 * timeline/markers.edl(CMX 3600)·project-handoff.json, subtitles/captions.*.srt·vtt, rights-manifest.json(evaluateExportRightsGate).
 */
import {
  compileProductionShotList, computeDialoguePacingPlan, exportShotListToCsv, formatTimecodeMs,
  type AnimaticCutInput, type ProductionShotListRow,
} from "../../animatic/studio-animatic-pacing-shotlist";
import { collectDocumentRightsAssets } from "../../export/studio-document-rights-collector";
import {
  assertExportRightsGateCleared, evaluateExportRightsGate,
  type ExportRightsGateAsset, type ExportRightsGateMode, type ExportRightsGateResult,
} from "../../export/studio-export-rights-gate";
import { localizePromoProject, planPromoLocale } from "../promo-locale-batch";
import {
  PROMO_ENDING_SECONDS, PROMO_FPS, promoFrameCount, promoSize, promoSrt, promoTimeline, promoVtt,
  type PromoProject,
} from "../promo-model";
import { createFallbackTextMeasurer, packPromoBatchZip, sanitizePromoFileSegment } from "./promo-batch-zip";
import { PROMO_BRAND_BATCH_HONEST_NOTICE_KO } from "./promo-brand-batch-queue";

import type { BubbleTextMeasurer } from "../../lettering/studio-bubble-text-fit";
import type { PromoTranslationBundle } from "../promo-translation-drafts";

export const VIDEO_HANDOFF_FILE_NAME = "toonstudio-video-handoff.zip";

export interface VideoHandoffPrevisRef {
  readonly sceneId?: string;
  readonly label?: string;
  readonly glbFileName?: string;
  readonly cameraJson?: Readonly<Record<string, unknown>>;
  readonly noteKo?: string;
}
export interface VideoHandoffAnimaticAsset { readonly fileName: string; readonly bytes: Uint8Array; readonly mimeType?: string }
export interface VideoHandoffKeyframeAsset {
  readonly panelId: string;
  readonly pngBytes: Uint8Array;
  readonly extension?: "png" | "jpg" | "webp";
}
const KEYFRAME_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/u;

/** 프로젝트 컷의 data URL 이미지를 외부 영상 툴 인계용 키프레임 바이트로 디코딩한다. */
export function extractProjectKeyframeAssets(project: PromoProject): VideoHandoffKeyframeAsset[] {
  const assets: VideoHandoffKeyframeAsset[] = [];
  for (const panel of project.panels) {
    const match = KEYFRAME_DATA_URL_RE.exec(panel.src.trim());
    if (!match?.[1] || !match[2]) continue;
    try {
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      if (bytes.byteLength === 0) continue;
      const extension = match[1] === "jpeg" ? "jpg" : match[1] === "webp" ? "webp" : "png";
      assets.push({ panelId: panel.id, pngBytes: bytes, extension });
    } catch {
      // 손상된 컷 데이터 URL은 건너뛰어 나머지 인계 파일을 보존한다.
    }
  }
  return assets;
}
export interface VideoHandoffBundleOptions {
  readonly sourceLocale?: string;
  readonly locales?: readonly string[];
  readonly translationBundle?: PromoTranslationBundle | null;
  readonly includeDrafts?: boolean;
  readonly includeStale?: boolean;
  readonly measurer?: BubbleTextMeasurer;
  readonly animatic?: VideoHandoffAnimaticAsset | null;
  readonly keyframes?: readonly VideoHandoffKeyframeAsset[];
  readonly previsRef?: VideoHandoffPrevisRef | null;
  readonly rightsMode?: ExportRightsGateMode;
  readonly rightsAssets?: readonly ExportRightsGateAsset[];
  readonly thirdPartyAttributionNotes?: string;
  readonly personalBackupAcknowledged?: boolean;
  readonly enforceRightsGate?: boolean;
}

const escapeCsvCell = (value: string | number) => {
  const raw = String(value);
  const safe = /^[=+\-@\t\r]/u.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

function framesToSmpte(frameIndex: number, fps = PROMO_FPS): string {
  const safe = Math.max(0, Math.floor(frameIndex));
  const totalSec = Math.floor(safe / fps);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(totalSec / 3600))}:${pad(Math.floor(totalSec / 60) % 60)}:${pad(totalSec % 60)}:${pad(safe % fps)}`;
}

const inferShotSize = (motion: string, zoom?: number) =>
  (zoom ?? 1) >= 1.5 || motion === "impact" || motion === "impact-settle" ? "CU"
    : motion === "still" || motion === "pull-out" ? "WS"
      : motion === "pan-up" || motion === "pan-down" ? "FS" : "MS";

const sanitizeComment = (text: string) => text.replace(/[\r\n]+/gu, " ").trim().slice(0, 120);

function collectMergedRightsAssets(options?: VideoHandoffBundleOptions): ExportRightsGateAsset[] {
  const collected = collectDocumentRightsAssets({ pages: [], thirdPartyAttributionNotes: options?.thirdPartyAttributionNotes });
  const merged = new Map<string, ExportRightsGateAsset>();
  for (const asset of collected.assets) merged.set(asset.assetId, asset);
  for (const asset of options?.rightsAssets ?? []) merged.set(asset.assetId, asset);
  return [...merged.values()].sort((a, b) => a.assetId.localeCompare(b.assetId));
}

/** PromoProject 타임라인을 애니매틱 샷 리스트 컴파일 입력으로 변환한다. */
export function buildPromoAnimaticCuts(project: PromoProject): AnimaticCutInput[] {
  const studio = project.voiceStudio;
  const speakers = new Map((studio?.speakers ?? []).map((s) => [s.id, s.name]));
  return promoTimeline(project).map((scene, index) => {
    const startSec = scene.from / PROMO_FPS;
    const endSec = (scene.from + scene.duration) / PROMO_FPS;
    const clips = (studio?.clips ?? []).filter((c) => c.panelId === scene.panel.id || (c.startSec >= startSec && c.startSec < endSec));
    const dialogues = clips.length > 0
      ? clips.map((c) => ({ id: c.id, speaker: speakers.get(c.speakerId) ?? "NARRATOR", text: c.text }))
      : scene.panel.caption.trim() ? [{ id: `${scene.panel.id}-caption`, speaker: "NARRATOR", text: scene.panel.caption }] : [];
    return {
      cutId: scene.panel.id, shotNumber: `SH${String(index + 1).padStart(2, "0")}`, sceneLabel: `CUT ${index + 1}`,
      shotSize: inferShotSize(scene.panel.motion, scene.panel.camera?.to.zoom),
      cameraMove: scene.panel.camera ? "custom-camera" : scene.panel.motion,
      characters: [...new Set(dialogues.map((d) => d.speaker).filter((s): s is string => Boolean(s)))],
      props: scene.panel.foregroundSrc ? ["foreground-layer"] : [],
      sfxTags: scene.panel.effect && scene.panel.effect !== "none" ? [scene.panel.effect] : [],
      dialogues, beatPacing: scene.panel.motion === "impact" || scene.panel.motion === "impact-settle" ? "action" : "normal",
      currentHoldMs: Math.max(200, Math.round((scene.duration * 1000) / PROMO_FPS)),
    };
  });
}

/** 표준 Fountain 대본 텍스트를 생성한다. */
export function buildScreenplayFountain(project: PromoProject): string {
  const lines = [`Title: ${project.title || "Untitled Promo"}`, "Credit: Created with", "Author: ToonStudio", `Notes: ${project.ratio} / ${project.seconds}s / ${PROMO_FPS}fps`, ""];
  if (project.synopsis.trim()) lines.push(`/* 시놉시스: ${project.synopsis.replaceAll("*/", "* /").trim()} */`, "");
  const studio = project.voiceStudio;
  const speakers = new Map((studio?.speakers ?? []).map((s) => [s.id, s.name]));
  promoTimeline(project).forEach((scene, index) => {
    lines.push(`INT. CUT ${String(index + 1).padStart(2, "0")} - ${formatTimecodeMs((scene.from * 1000) / PROMO_FPS)} TO ${formatTimecodeMs(((scene.from + scene.duration) * 1000) / PROMO_FPS)} #${scene.panel.id}#`, "");
    lines.push(scene.panel.description.trim() || `연출: ${scene.panel.motion}, 전환: ${scene.panel.transition ?? "fade"}`, "");
    const clips = (studio?.clips ?? []).filter((c) => c.panelId === scene.panel.id || (c.startSec >= scene.from / PROMO_FPS && c.startSec < (scene.from + scene.duration) / PROMO_FPS));
    if (clips.length > 0) for (const c of clips) lines.push((speakers.get(c.speakerId) ?? "NARRATOR").toUpperCase(), c.text.replace(/[\r\n]+/gu, " ").trim(), "");
    else if (scene.panel.caption.trim()) lines.push("NARRATOR", `(자막) ${scene.panel.caption.replace(/[\r\n]+/gu, " ").trim()}`, "");
  });
  if (project.cta.trim()) lines.push("INT. ENDING CARD - CTA", "", "NARRATOR", project.cta.replace(/[\r\n]+/gu, " ").trim(), "");
  return lines.join("\n");
}

/** 대사·자막 라인별 RFC-4180 CSV (UTF-8 BOM 포함, 수식 인젝션 방어). */
export function buildDialogueLinesCsv(project: PromoProject): string {
  const rows = [["라인 번호", "컷 ID", "시작 타임코드", "종료 타임코드", "예상 길이(ms)", "화자", "감정·연출 메모", "대사"].map(escapeCsvCell).join(",")];
  let lineNo = 1;
  const studio = project.voiceStudio;
  const speakers = new Map((studio?.speakers ?? []).map((s) => [s.id, s.name]));
  if (studio && studio.clips.length > 0) {
    for (const c of [...studio.clips].sort((a, b) => a.startSec - b.startSec || a.id.localeCompare(b.id))) {
      const startMs = Math.round(c.startSec * 1000);
      const durationMs = Math.max(100, Math.round(c.durationSec * 1000));
      rows.push([lineNo++, c.panelId ?? "-", formatTimecodeMs(startMs), formatTimecodeMs(startMs + durationMs), durationMs, speakers.get(c.speakerId) ?? "NARRATOR", studio.captionMode, c.text].map(escapeCsvCell).join(","));
    }
  } else {
    for (const scene of promoTimeline(project)) {
      if (!scene.panel.caption.trim()) continue;
      const startMs = Math.round((scene.from * 1000) / PROMO_FPS);
      const durationMs = Math.max(100, Math.round((scene.duration * 1000) / PROMO_FPS));
      rows.push([lineNo++, scene.panel.id, formatTimecodeMs(startMs), formatTimecodeMs(startMs + durationMs), durationMs, "NARRATOR", scene.panel.motion, scene.panel.caption].map(escapeCsvCell).join(","));
    }
  }
  return `\uFEFF${rows.join("\r\n")}`;
}

/** CMX 3600 Non-Drop Frame EDL 마커·컷 리스트를 생성한다. */
export function buildCmx3600Edl(project: PromoProject): string {
  const safeTitle = (project.title || "TOONSTUDIO_PROMO").replace(/[^A-Za-z0-9 _-]+/gu, "_").trim() || "TOONSTUDIO_PROMO";
  const lines = [`TITLE: ${safeTitle.slice(0, 64)}`, "FCM: NON-DROP FRAME", ""];
  let idx = 1;
  promoTimeline(project).forEach((scene, index) => {
    lines.push(`${String(idx++).padStart(3, "0")}  AX       V     C        00:00:00:00 ${framesToSmpte(scene.duration)} ${framesToSmpte(scene.from)} ${framesToSmpte(scene.from + scene.duration)}`);
    lines.push(`* FROM CLIP NAME: cut-${String(index + 1).padStart(2, "0")}-${sanitizePromoFileSegment(scene.panel.id, "panel")}.png`);
    if (scene.panel.caption.trim()) lines.push(`* COMMENT: ${sanitizeComment(scene.panel.caption)}`);
    lines.push("");
  });
  const totalFrames = promoFrameCount(project);
  lines.push(`${String(idx++).padStart(3, "0")}  BL       V     C        00:00:00:00 ${framesToSmpte(PROMO_ENDING_SECONDS * PROMO_FPS)} ${framesToSmpte(totalFrames - PROMO_ENDING_SECONDS * PROMO_FPS)} ${framesToSmpte(totalFrames)}`, "* FROM CLIP NAME: ending-cta-card");
  if (project.cta.trim()) lines.push(`* COMMENT: CTA - ${sanitizeComment(project.cta)}`);
  lines.push("");
  if (project.audio) lines.push(`${String(idx++).padStart(3, "0")}  AX       A     C        00:00:00:00 ${framesToSmpte(totalFrames)} 00:00:00:00 ${framesToSmpte(totalFrames)}`, "* FROM CLIP NAME: bgm-track", "");
  if (project.voiceover && project.voiceover.startSec < project.seconds) {
    const start = Math.round(project.voiceover.startSec * PROMO_FPS);
    const end = Math.min(totalFrames, Math.round((project.voiceover.startSec + project.voiceover.durationSec) * PROMO_FPS));
    lines.push(`${String(idx++).padStart(3, "0")}  AX       A2    C        00:00:00:00 ${framesToSmpte(end - start)} ${framesToSmpte(start)} ${framesToSmpte(end)}`, "* FROM CLIP NAME: voiceover-track", "");
  }
  return lines.join("\n");
}

/** 외부 영상 툴 인계용 파일 맵과 권리 게이트 판정 결과를 조립한다. */
export function buildVideoHandoffPackageFiles(
  project: PromoProject,
  options: VideoHandoffBundleOptions = {},
): { readonly files: Record<string, string | Uint8Array>; readonly rightsGate: ExportRightsGateResult; readonly shotListRows: readonly ProductionShotListRow[]; readonly fileList: readonly string[] } {
  if (!project.panels.length) throw new Error("컷이 없어 인계 패키지를 만들 수 없어요. 컷을 먼저 추가해 주세요.");
  const sourceLocale = options.sourceLocale ?? "ko";
  const rightsGate = evaluateExportRightsGate({ mode: options.rightsMode ?? "commercial", assets: collectMergedRightsAssets(options), personalBackupAcknowledged: options.personalBackupAcknowledged });
  const cuts = buildPromoAnimaticCuts(project);
  const pacingPlan = computeDialoguePacingPlan(cuts);
  const shotListRows = compileProductionShotList(cuts);
  const resolution = promoSize(project.ratio, 1080);
  const totalFrames = promoFrameCount(project);

  const files: Record<string, string | Uint8Array> = {
    "script/screenplay.fountain": buildScreenplayFountain(project),
    "script/dialogue-lines.csv": buildDialogueLinesCsv(project),
    "shotlist/shotlist.csv": `\uFEFF${exportShotListToCsv(shotListRows)}`,
    "shotlist/shotlist.json": JSON.stringify({ schema: "toonstudio.handoff-shotlist", fps: PROMO_FPS, resolution, totalFrames, rows: shotListRows, dialoguePacingHint: pacingPlan.entries }, null, 2),
    "timeline/markers.edl": buildCmx3600Edl(project),
    "timeline/project-handoff.json": JSON.stringify({
      schema: "toonstudio.video-handoff", title: project.title, cta: project.cta, ratio: project.ratio,
      resolution, fps: PROMO_FPS, seconds: project.seconds, totalFrames, style: project.style,
      presentation: project.presentation ?? null,
      scenes: promoTimeline(project).map((scene, index) => ({
        shotNumber: `SH${String(index + 1).padStart(2, "0")}`, id: scene.panel.id,
        startFrame: scene.from, durationFrames: scene.duration,
        startTimecode: formatTimecodeMs((scene.from * 1000) / PROMO_FPS), endTimecode: formatTimecodeMs(((scene.from + scene.duration) * 1000) / PROMO_FPS),
        motion: scene.panel.motion, camera: scene.panel.camera ?? null, transition: scene.panel.transition ?? "fade",
        effect: scene.panel.effect ?? "none", fit: scene.panel.fit, caption: scene.panel.caption, description: scene.panel.description,
      })),
      ending: { startFrame: totalFrames - PROMO_ENDING_SECONDS * PROMO_FPS, durationFrames: PROMO_ENDING_SECONDS * PROMO_FPS, caption: project.cta },
      hasBgm: Boolean(project.audio), hasVoiceover: Boolean(project.voiceover), previsRef: options.previsRef ?? null,
      honestNoticeKo: PROMO_BRAND_BATCH_HONEST_NOTICE_KO,
    }, null, 2),
    [`subtitles/captions.${sanitizePromoFileSegment(sourceLocale, "ko")}.srt`]: promoSrt(project),
    [`subtitles/captions.${sanitizePromoFileSegment(sourceLocale, "ko")}.vtt`]: promoVtt(project),
  };

  if (options.translationBundle && options.locales?.length) {
    for (const locale of options.locales) {
      if (locale === sourceLocale) continue;
      const plan = planPromoLocale(project, options.translationBundle, { locale, title: "", cta: "", policy: { includeDrafts: options.includeDrafts ?? false, includeStale: options.includeStale ?? false } }, options.measurer ?? createFallbackTextMeasurer());
      const localized = localizePromoProject(project, plan).full;
      const safeLoc = sanitizePromoFileSegment(locale, "loc");
      files[`subtitles/captions.${safeLoc}.srt`] = promoSrt(localized);
      files[`subtitles/captions.${safeLoc}.vtt`] = promoVtt(localized);
    }
  }
  if (options.animatic) files[`animatic/${sanitizePromoFileSegment(options.animatic.fileName, "animatic.webm")}`] = options.animatic.bytes;
  for (const frame of options.keyframes ?? []) {
    const ext = frame.extension ?? "png";
    files[`animatic/keyframes/${sanitizePromoFileSegment(frame.panelId, "cut")}.${ext}`] = frame.pngBytes;
  }
  if (options.previsRef) files["previs-3d/camera-reference.json"] = JSON.stringify({ schema: "toonstudio.previs-camera-reference", ...options.previsRef, noteKo: options.previsRef.noteKo ?? "원본 3D 재렌더 서버 없이 카메라·파일 참조 정보만 담았어요." }, null, 2);
  files["rights-manifest.json"] = JSON.stringify({ schema: "toonstudio.handoff-rights-manifest", ...rightsGate, honestNoticeKo: PROMO_BRAND_BATCH_HONEST_NOTICE_KO }, null, 2);
  files["README-HANDOFF.txt"] = [
    "ToonStudio 외부 영상 툴 무손실 인계 패키지", "", PROMO_BRAND_BATCH_HONEST_NOTICE_KO, "",
    "- script/screenplay.fountain, script/dialogue-lines.csv",
    "- shotlist/shotlist.csv, shotlist/shotlist.json",
    "- timeline/markers.edl (CMX 3600), timeline/project-handoff.json",
    "- subtitles/captions.<locale>.srt, .vtt",
    ...(options.animatic ? [`- animatic/${sanitizePromoFileSegment(options.animatic.fileName, "animatic.webm")}`] : []),
    ...((options.keyframes?.length ?? 0) > 0 ? [`- animatic/keyframes/* (${options.keyframes!.length}컷 원본 이미지)`] : []),
    ...(options.previsRef ? ["- previs-3d/camera-reference.json"] : []),
    "- rights-manifest.json", "", `권리 점검 판정: ${rightsGate.decision} (${rightsGate.summaryKo})`, "",
  ].join("\n");
  return { files, rightsGate, shotListRows, fileList: Object.keys(files).sort((a, b) => a.localeCompare(b)) };
}

/** 외부 영상 툴 인계 ZIP 바이트를 생성한다(권리 차단 시 fail-closed, 동적 import("fflate")). */
export async function buildVideoHandoffPackageZip(
  project: PromoProject,
  options: VideoHandoffBundleOptions = {},
): Promise<{ readonly zipBytes: Uint8Array; readonly fileName: string; readonly rightsGate: ExportRightsGateResult; readonly fileList: readonly string[]; readonly totalUncompressedBytes: number }> {
  const { files, rightsGate, fileList } = buildVideoHandoffPackageFiles(project, options);
  if (options.enforceRightsGate !== false) {
    assertExportRightsGateCleared({ mode: rightsGate.mode, assets: collectMergedRightsAssets(options), personalBackupAcknowledged: options.personalBackupAcknowledged });
  }
  const ordered: Record<string, string | Uint8Array> = {};
  for (const path of fileList) if (files[path] !== undefined) ordered[path] = files[path]!;
  const { zipBytes, totalUncompressedBytes } = await packPromoBatchZip(ordered, { overLimitMessage: "인계 패키지가 200MB를 넘어요. 애니매틱·키프레임 용량을 줄여 주세요." });
  return { zipBytes, fileName: VIDEO_HANDOFF_FILE_NAME, rightsGate, fileList, totalUncompressedBytes };
}
