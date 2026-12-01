/**
 * 3-Way 트랜스미디어 IP 컴파일러:
 * 구조화된 웹툰 원고 에피소드에서 Ren'Py 비주얼 노벨 스크립트,
 * SSML 1.1 오디오 드라마 대본, 9:16 숏폼 깊이 분리 샷리스트를 결정론적으로 산출한다.
 */

export type DialogueEmotion = "neutral" | "joy" | "anger" | "sadness" | "fear" | "whisper" | "shout";
export type LayerDepthBand = "foreground" | "midground" | "background";
export type ShortFormCameraMove = "static" | "pan-down" | "pan-up" | "zoom-in" | "zoom-out" | "dolly-parallax";

export interface EpisodeLayerSpec {
  readonly id: string;
  readonly label: string;
  readonly depthBand: LayerDepthBand;
  readonly parallaxFactor?: number;
}

export interface DialogueChoiceSpec {
  readonly id: string;
  readonly label: string;
  readonly targetCutId: string;
}

export interface EpisodeDialogueLine {
  readonly id: string;
  readonly speakerId: string;
  readonly speakerName: string;
  readonly text: string;
  readonly emotion?: DialogueEmotion;
  readonly pitchOffsetPct?: number;
  readonly ratePct?: number;
  readonly pauseAfterMs?: number;
}

export interface EpisodeSfxCue {
  readonly id: string;
  readonly label: string;
  readonly category?: "impact" | "ambient" | "ui" | "foley" | "music";
  readonly volumeDb?: number;
  readonly assetSlug?: string;
}

export interface EpisodeCutSpec {
  readonly cutId: string;
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly stageDirection: string;
  readonly gutterAfterPx: number;
  readonly cameraMove?: ShortFormCameraMove;
  readonly dominantEmotion?: DialogueEmotion;
  readonly layers: readonly EpisodeLayerSpec[];
  readonly dialogues: readonly EpisodeDialogueLine[];
  readonly sfxCues?: readonly EpisodeSfxCue[];
  readonly choices?: readonly DialogueChoiceSpec[];
}

export interface EpisodeStructuredScript {
  readonly episodeId: string;
  readonly title: string;
  readonly locale: string;
  readonly bpm?: number;
  readonly defaultVoiceLang?: string;
  readonly cuts: readonly EpisodeCutSpec[];
}

export interface CompileThreeWayOptions {
  readonly shortsBudgetSec?: number;
  readonly bpm?: number;
  readonly gutterMsPerPx?: number;
  readonly minGutterBreakMs?: number;
  readonly maxGutterBreakMs?: number;
  readonly transitionEffect?: "dissolve" | "fade" | "vpunch";
}

export interface RenpyCharacterDefinition {
  readonly speakerId: string;
  readonly variableName: string;
  readonly displayName: string;
  readonly defineLine: string;
}

export interface RenpyCompileResult {
  readonly format: "renpy-vn";
  readonly filename: string;
  readonly scriptText: string;
  readonly characterDefinitions: readonly RenpyCharacterDefinition[];
  readonly sceneCount: number;
  readonly dialogueCount: number;
  readonly branchCount: number;
  readonly warnings: readonly string[];
}

export interface SsmlSpeakerProfile {
  readonly speakerId: string;
  readonly speakerName: string;
  readonly basePitchPct: number;
  readonly baseRatePct: number;
  readonly voiceHint: string;
}

export interface SsmlCompileResult {
  readonly format: "ssml-audio-drama";
  readonly filename: string;
  readonly ssmlXml: string;
  readonly speakerProfiles: readonly SsmlSpeakerProfile[];
  readonly totalBreaksMs: number;
  readonly estimatedDurationMs: number;
  readonly sfxCueCount: number;
  readonly warnings: readonly string[];
}

export interface ShortFormCameraKeyframe {
  readonly startXNorm: number;
  readonly startYNorm: number;
  readonly startZoom: number;
  readonly endXNorm: number;
  readonly endYNorm: number;
  readonly endZoom: number;
  readonly easing: "linear" | "ease-out" | "ease-in-out";
}

export interface ShortFormParallaxLayer {
  readonly layerId: string;
  readonly label: string;
  readonly depthBand: LayerDepthBand;
  readonly parallaxMultiplier: number;
}

export interface ShortFormShotItem {
  readonly shotIndex: number;
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly aspectRatio: "9:16";
  readonly outputWidthPx: 1080;
  readonly outputHeightPx: 1920;
  readonly startTimeMs: number;
  readonly durationMs: number;
  readonly beatCount: number;
  readonly cameraMove: ShortFormCameraMove;
  readonly keyframe: ShortFormCameraKeyframe;
  readonly parallaxLayers: readonly ShortFormParallaxLayer[];
  readonly captionSummary: string;
}

export interface ShortFormShotListResult {
  readonly format: "shortform-9x16";
  readonly aspectRatio: "9:16";
  readonly resolutionLabel: "1080x1920";
  readonly bpm: number;
  readonly beatDurationMs: number;
  readonly budgetMs: number;
  readonly totalDurationMs: number;
  readonly budgetStatus: "within-budget" | "over-budget";
  readonly overBudgetMs: number;
  readonly shots: readonly ShortFormShotItem[];
  readonly warnings: readonly string[];
}

export interface ThreeWayTransmediaBundle {
  readonly episodeId: string;
  readonly title: string;
  readonly renpy: RenpyCompileResult;
  readonly ssml: SsmlCompileResult;
  readonly shortForm: ShortFormShotListResult;
}

const DEFAULT_PARALLAX_BY_BAND: Readonly<Record<LayerDepthBand, number>> = Object.freeze({
  foreground: 1.35,
  midground: 1.0,
  background: 0.55,
});

interface EmotionProsodyDelta {
  readonly rateOffsetPct: number;
  readonly pitchOffsetPct: number;
  readonly volume: "x-soft" | "soft" | "medium" | "loud" | "x-loud";
}

const EMOTION_PROSODY_MAP: Readonly<Record<DialogueEmotion, EmotionProsodyDelta>> = Object.freeze({
  neutral: { rateOffsetPct: 0, pitchOffsetPct: 0, volume: "medium" },
  joy: { rateOffsetPct: 8, pitchOffsetPct: 6, volume: "medium" },
  anger: { rateOffsetPct: 10, pitchOffsetPct: -4, volume: "loud" },
  sadness: { rateOffsetPct: -14, pitchOffsetPct: -6, volume: "soft" },
  fear: { rateOffsetPct: 12, pitchOffsetPct: 9, volume: "soft" },
  whisper: { rateOffsetPct: -10, pitchOffsetPct: -2, volume: "x-soft" },
  shout: { rateOffsetPct: 14, pitchOffsetPct: 8, volume: "x-loud" },
});

function fnv1a32Hex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function clampFinite(value: number | undefined, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function stripUnsafeControlChars(raw: string, preserveNewlines: boolean): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 0x0d) {
      if (preserveNewlines && i + 1 < raw.length && raw.charCodeAt(i + 1) === 0x0a) {
        i += 1;
      }
      out += preserveNewlines ? "\n" : " ";
      continue;
    }
    if (code === 0x0a) {
      out += preserveNewlines ? "\n" : " ";
      continue;
    }
    if (code === 0x09) {
      out += " ";
      continue;
    }
    if (code < 0x20 || code === 0x7f || code === 0xfffe || code === 0xffff) {
      continue;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < raw.length ? raw.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += raw[i] + raw[i + 1];
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    out += raw[i];
  }
  return out;
}

/** Ren'Py 식별자(변수/라벨/씬)를 안전한 ASCII 소문자 스네이크케이스로 정규화한다. */
export function sanitizeRenpyIdentifier(raw: string, prefix: string): string {
  const safePrefix = prefix.toLowerCase().replace(/[^a-z]/g, "") || "id";
  const ascii = raw.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28);
  const hash = fnv1a32Hex(raw).slice(0, 6);
  return ascii.length > 0 ? `${safePrefix}_${ascii}_${hash}` : `${safePrefix}_${hash}`;
}

/** Ren'Py 문자열 문법 인젝션(\\, \", 개행, %, [, { 보간 및 태그)을 완전 차단한다. */
export function escapeRenpyString(raw: string): string {
  const cleaned = stripUnsafeControlChars(raw, true);
  let out = "";
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === "\\") out += "\\\\";
    else if (ch === "\"") out += "\\\"";
    else if (ch === "\n") out += "\\n";
    else if (ch === "%") out += "%%";
    else if (ch === "[") out += "[[";
    else if (ch === "{") out += "{{";
    else out += ch;
  }
  return out;
}

function sanitizeRenpyComment(raw: string): string {
  return stripUnsafeControlChars(raw, false).trim();
}

function sanitizeAssetSlug(raw: string, fallback: string): string {
  const slug = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return slug.length > 0 ? slug : fallback;
}

/** XML 1.0 / SSML 텍스트 및 속성 인젝션과 비허용 제어문자를 차단한다. */
export function escapeXmlEntity(raw: string): string {
  const cleaned = stripUnsafeControlChars(raw, false);
  let out = "";
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === "&") out += "&amp;";
    else if (ch === "<") out += "&lt;";
    else if (ch === ">") out += "&gt;";
    else if (ch === "\"") out += "&quot;";
    else if (ch === "'") out += "&apos;";
    else out += ch;
  }
  return out;
}

function sanitizeXmlComment(raw: string): string {
  // XML 주석 내부에도 원시 태그('<', '>')와 금지 시퀀스('--', 끝 '-')가 남지 않도록 완전 이스케이프한다.
  const escaped = escapeXmlEntity(raw).trim();
  const noDoubleHyphen = escaped.replace(/--+/g, "- -");
  return noDoubleHyphen.endsWith("-") ? `${noDoubleHyphen} ` : noDoubleHyphen;
}

function formatSignedPercent(value: number): string {
  const rounded = Math.round(value);
  return rounded >= 0 ? `+${rounded}%` : `${rounded}%`;
}

/** 1) Ren'Py 비주얼 노벨 패키지(`script.rpy`) 결정론적 컴파일러 */
export function compileRenpyScript(
  script: EpisodeStructuredScript,
  options: CompileThreeWayOptions = {},
): RenpyCompileResult {
  const transition = options.transitionEffect ?? "dissolve";
  const warnings: string[] = [];
  const speakerMap = new Map<string, RenpyCharacterDefinition>();
  const cutLabelMap = new Map<string, string>();

  for (const cut of script.cuts) {
    cutLabelMap.set(cut.cutId, sanitizeRenpyIdentifier(cut.cutId, "cut"));
    for (const line of cut.dialogues) {
      if (!speakerMap.has(line.speakerId)) {
        const variableName = sanitizeRenpyIdentifier(line.speakerId, "c");
        speakerMap.set(line.speakerId, {
          speakerId: line.speakerId,
          variableName,
          displayName: line.speakerName,
          defineLine: `define ${variableName} = Character("${escapeRenpyString(line.speakerName)}")`,
        });
      }
    }
  }

  const characterDefinitions = Array.from(speakerMap.values());
  const lines: string[] = [
    `# ToonStudio Ren'Py 컴파일 출력 — ${sanitizeRenpyComment(script.title)} (${sanitizeRenpyComment(script.episodeId)})`,
    "",
    ...characterDefinitions.map((def) => def.defineLine),
  ];
  if (characterDefinitions.length > 0) lines.push("");

  lines.push(`label ${sanitizeRenpyIdentifier(script.episodeId, "ep")}_start:`);
  if (script.cuts.length === 0) {
    warnings.push("에피소드에 컴파일할 컷이 없어 빈 종료 라벨만 생성했습니다.");
    lines.push("    return");
  }

  let currentSceneId = "";
  let sceneCount = 0;
  let dialogueCount = 0;
  let branchCount = 0;

  for (const cut of script.cuts) {
    const cutLabel = cutLabelMap.get(cut.cutId) ?? sanitizeRenpyIdentifier(cut.cutId, "cut");
    lines.push(`    jump ${cutLabel}`, "", `label ${cutLabel}:`);

    if (cut.sceneId !== currentSceneId) {
      currentSceneId = cut.sceneId;
      sceneCount += 1;
      lines.push(`    scene ${sanitizeRenpyIdentifier(cut.sceneId, "bg")} with ${transition}`);
    }
    if (cut.stageDirection.trim().length > 0) {
      lines.push(`    # 지문: ${sanitizeRenpyComment(cut.stageDirection)}`);
    }
    for (const sfx of cut.sfxCues ?? []) {
      const slug = sanitizeAssetSlug(sfx.assetSlug ?? sfx.id, "sfx_cue");
      lines.push(`    # SFX: ${sanitizeRenpyComment(sfx.label)}`, `    play sound "audio/${slug}.ogg"`);
    }
    for (const line of cut.dialogues) {
      const varName = speakerMap.get(line.speakerId)?.variableName ?? sanitizeRenpyIdentifier(line.speakerId, "c");
      lines.push(`    ${varName} "${escapeRenpyString(line.text)}"`);
      dialogueCount += 1;
    }
    if (cut.choices && cut.choices.length > 0) {
      branchCount += 1;
      lines.push("    menu:");
      for (const choice of cut.choices) {
        const targetLabel = cutLabelMap.get(choice.targetCutId);
        lines.push(`        "${escapeRenpyString(choice.label)}":`);
        if (targetLabel) {
          lines.push(`            jump ${targetLabel}`);
        } else {
          warnings.push(
            `컷 ${cut.cutId}의 선택지 "${sanitizeRenpyComment(choice.label)}" 대상(${choice.targetCutId})이 없어 종료로 대체했습니다.`,
          );
          lines.push("            return");
        }
      }
    }
  }
  if (script.cuts.length > 0) lines.push("    return");

  return {
    format: "renpy-vn",
    filename: `${sanitizeAssetSlug(script.episodeId, "episode")}.rpy`,
    scriptText: lines.join("\n"),
    characterDefinitions,
    sceneCount,
    dialogueCount,
    branchCount,
    warnings,
  };
}

/** 2) SSML 1.1 오디오 드라마 대본 컴파일러 */
export function compileSsmlAudioDrama(
  script: EpisodeStructuredScript,
  options: CompileThreeWayOptions = {},
): SsmlCompileResult {
  const gutterMsPerPx = clampFinite(options.gutterMsPerPx, 4.5, 0.5, 25);
  const minBreakMs = clampFinite(options.minGutterBreakMs, 150, 50, 1500);
  const maxBreakMs = clampFinite(options.maxGutterBreakMs, 2600, minBreakMs, 5000);
  const voiceLang = sanitizeAssetSlug(script.defaultVoiceLang ?? script.locale, "ko-KR").replace(/_/g, "-");

  const warnings: string[] = [];
  const profileMap = new Map<string, SsmlSpeakerProfile>();
  const xmlLines: string[] = [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    `<speak version="1.1" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${escapeXmlEntity(voiceLang)}">`,
    `  <!-- Episode: ${sanitizeXmlComment(script.title)} (${sanitizeXmlComment(script.episodeId)}) -->`,
  ];

  let totalBreaksMs = 0;
  let estimatedSpeechMs = 0;
  let sfxCueCount = 0;

  for (const cut of script.cuts) {
    xmlLines.push(`  <!-- Cut ${sanitizeXmlComment(cut.cutId)}: ${sanitizeXmlComment(cut.sceneTitle)} -->`);
    if (cut.stageDirection.trim().length > 0) {
      xmlLines.push(`  <!-- Stage: ${sanitizeXmlComment(cut.stageDirection)} -->`);
    }
    for (const sfx of cut.sfxCues ?? []) {
      sfxCueCount += 1;
      const slug = sanitizeAssetSlug(sfx.assetSlug ?? sfx.id, `sfx_${sfxCueCount}`);
      xmlLines.push(
        `  <!-- SFX Cue [${sanitizeXmlComment(sfx.category ?? "foley")}]: ${sanitizeXmlComment(sfx.label)} -->`,
        `  <audio src="sfx/${escapeXmlEntity(slug)}.wav">${escapeXmlEntity(sfx.label)}</audio>`,
      );
      estimatedSpeechMs += 450;
    }
    for (const line of cut.dialogues) {
      let profile = profileMap.get(line.speakerId);
      if (!profile) {
        const idx = profileMap.size;
        profile = {
          speakerId: line.speakerId,
          speakerName: line.speakerName,
          basePitchPct: ((idx % 5) - 2) * 3,
          baseRatePct: 100 + ((idx % 3) - 1) * 4,
          voiceHint: `${voiceLang}-speaker-${idx + 1}`,
        };
        profileMap.set(line.speakerId, profile);
      }

      const delta = EMOTION_PROSODY_MAP[line.emotion ?? cut.dominantEmotion ?? "neutral"];
      const ratePct = Math.round(clampFinite(line.ratePct, profile.baseRatePct + delta.rateOffsetPct, 60, 160));
      const pitchPct = Math.round(clampFinite(line.pitchOffsetPct, profile.basePitchPct + delta.pitchOffsetPct, -25, 25));

      xmlLines.push(
        `  <p><s data-speaker="${escapeXmlEntity(line.speakerName)}"><prosody rate="${ratePct}%" pitch="${formatSignedPercent(pitchPct)}" volume="${delta.volume}">${escapeXmlEntity(line.text)}</prosody></s></p>`,
      );
      estimatedSpeechMs += Math.max(600, Math.round((line.text.trim().length * 115 * 100) / ratePct));

      if (typeof line.pauseAfterMs === "number" && Number.isFinite(line.pauseAfterMs) && line.pauseAfterMs > 0) {
        const pauseMs = Math.round(clampFinite(line.pauseAfterMs, 250, 80, 3000));
        xmlLines.push(`  <break time="${pauseMs}ms"/>`);
        totalBreaksMs += pauseMs;
      }
    }

    const gutterPx = clampFinite(cut.gutterAfterPx, 0, 0, 4000);
    if (cut.gutterAfterPx < 0 || !Number.isFinite(cut.gutterAfterPx)) {
      warnings.push(`컷 ${cut.cutId}의 여백 값이 비정상이어서 최소 휴지(${minBreakMs}ms)로 보정했습니다.`);
    }
    const gutterBreakMs = Math.round(clampFinite(gutterPx * gutterMsPerPx, minBreakMs, minBreakMs, maxBreakMs));
    xmlLines.push(`  <break time="${gutterBreakMs}ms"/>`);
    totalBreaksMs += gutterBreakMs;
  }

  xmlLines.push("</speak>");
  return {
    format: "ssml-audio-drama",
    filename: `${sanitizeAssetSlug(script.episodeId, "episode")}.ssml`,
    ssmlXml: xmlLines.join("\n"),
    speakerProfiles: Array.from(profileMap.values()),
    totalBreaksMs,
    estimatedDurationMs: estimatedSpeechMs + totalBreaksMs,
    sfxCueCount,
    warnings,
  };
}

function buildCameraKeyframe(move: ShortFormCameraMove): ShortFormCameraKeyframe {
  switch (move) {
    case "pan-down":
      return { startXNorm: 0.5, startYNorm: 0.22, startZoom: 1.08, endXNorm: 0.5, endYNorm: 0.78, endZoom: 1.08, easing: "ease-in-out" };
    case "pan-up":
      return { startXNorm: 0.5, startYNorm: 0.78, startZoom: 1.08, endXNorm: 0.5, endYNorm: 0.22, endZoom: 1.08, easing: "ease-in-out" };
    case "zoom-in":
      return { startXNorm: 0.5, startYNorm: 0.5, startZoom: 1.0, endXNorm: 0.5, endYNorm: 0.46, endZoom: 1.24, easing: "ease-out" };
    case "zoom-out":
      return { startXNorm: 0.5, startYNorm: 0.46, startZoom: 1.24, endXNorm: 0.5, endYNorm: 0.5, endZoom: 1.0, easing: "ease-out" };
    case "dolly-parallax":
      return { startXNorm: 0.44, startYNorm: 0.42, startZoom: 1.06, endXNorm: 0.56, endYNorm: 0.58, endZoom: 1.18, easing: "ease-in-out" };
    case "static":
    default:
      return { startXNorm: 0.5, startYNorm: 0.5, startZoom: 1.0, endXNorm: 0.5, endYNorm: 0.5, endZoom: 1.0, easing: "linear" };
  }
}

/** 3) 9:16 숏폼 깊이 분리(패럴랙스) + BPM 비트 동기화 샷리스트 컴파일러 */
export function compileShortFormShotList(
  script: EpisodeStructuredScript,
  options: CompileThreeWayOptions = {},
): ShortFormShotListResult {
  const bpm = Math.round(clampFinite(options.bpm ?? script.bpm, 120, 40, 220));
  const beatDurationMs = Math.round(60_000 / bpm);
  const budgetSec = clampFinite(options.shortsBudgetSec, 60, 10, 180);
  const budgetMs = Math.round(budgetSec * 1000);
  const warnings: string[] = [];

  let cursorMs = 0;
  const shots: ShortFormShotItem[] = script.cuts.map((cut, idx) => {
    const totalChars = cut.dialogues.reduce((sum, d) => sum + d.text.trim().length, 0);
    const rawNeedMs = 1200 + totalChars * 85 + (cut.sfxCues?.length ?? 0) * 300;
    const beatCount = Math.max(2, Math.min(16, Math.ceil(rawNeedMs / beatDurationMs)));
    const durationMs = beatCount * beatDurationMs;
    const move: ShortFormCameraMove =
      cut.cameraMove ?? (cut.layers.length >= 3 ? "dolly-parallax" : idx % 2 === 0 ? "pan-down" : "zoom-in");

    const parallaxLayers: ShortFormParallaxLayer[] =
      cut.layers.length > 0
        ? cut.layers.map((layer) => ({
            layerId: layer.id,
            label: layer.label,
            depthBand: layer.depthBand,
            parallaxMultiplier: Number(clampFinite(layer.parallaxFactor, DEFAULT_PARALLAX_BY_BAND[layer.depthBand], 0.1, 2.5).toFixed(2)),
          }))
        : [{ layerId: `${cut.cutId}-mid`, label: "기본 중경 레이어", depthBand: "midground", parallaxMultiplier: 1.0 }];

    const firstDialogue = cut.dialogues[0];
    const startTimeMs = cursorMs;
    cursorMs += durationMs;

    return {
      shotIndex: idx + 1,
      cutId: cut.cutId,
      sceneTitle: cut.sceneTitle,
      aspectRatio: "9:16",
      outputWidthPx: 1080,
      outputHeightPx: 1920,
      startTimeMs,
      durationMs,
      beatCount,
      cameraMove: move,
      keyframe: buildCameraKeyframe(move),
      parallaxLayers,
      captionSummary: firstDialogue
        ? `${firstDialogue.speakerName}: ${firstDialogue.text.slice(0, 36)}`
        : cut.stageDirection.slice(0, 36) || cut.sceneTitle,
    };
  });

  const overBudgetMs = Math.max(0, cursorMs - budgetMs);
  const budgetStatus = overBudgetMs > 0 ? "over-budget" : "within-budget";
  if (overBudgetMs > 0) {
    warnings.push(
      `총 숏폼 러닝타임(${(cursorMs / 1000).toFixed(1)}초)이 쇼츠 예산(${budgetSec}초)을 ${(overBudgetMs / 1000).toFixed(1)}초 초과했습니다.`,
    );
  }

  return {
    format: "shortform-9x16",
    aspectRatio: "9:16",
    resolutionLabel: "1080x1920",
    bpm,
    beatDurationMs,
    budgetMs,
    totalDurationMs: cursorMs,
    budgetStatus,
    overBudgetMs,
    shots,
    warnings,
  };
}

/** 3종 트랜스미디어 산출물을 원클릭으로 동시 컴파일한다. */
export function compileEpisodeThreeWay(
  script: EpisodeStructuredScript,
  options: CompileThreeWayOptions = {},
): ThreeWayTransmediaBundle {
  return {
    episodeId: script.episodeId,
    title: script.title,
    renpy: compileRenpyScript(script, options),
    ssml: compileSsmlAudioDrama(script, options),
    shortForm: compileShortFormShotList(script, options),
  };
}
