/**
 * 스토리 콘티 → 모션 웹툰(애니매틱 무비) 1클릭 변환 인계 및
 * 제작 지시서 JSON(카메라·색·대사 메타데이터) 내보내기 엔진.
 */
import type { VoiceCharacterPresetId } from "@/shared/voice/voice-character-presets";
import {
  clampCutDuration,
  clampIntensity,
  validateMotionEpisode,
  type CameraMove,
  type CutTransition,
  type DialogueLine,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
  type MotionSfxCue,
} from "../../motion-webtoon/motion-webtoon-model";
import { buildCutSfxCues } from "../../motion-webtoon/motion-webtoon-sfx-auto";
import { motionEpisodeDeviceRepository } from "../../motion-webtoon/motion-webtoon-device-storage";
import { isStoryRasterDataUrl } from "./story-image-model";
import { rasterizeStoryMotionPreviews } from "./story-motion-preview-raster";
import { exportPlotrTextConti } from "./story-beat-consistency-and-batch";
import {
  PLOTR_EFFECT_LINE_LABELS,
  PLOTR_FORMAT_META,
  type PlotrCutCard,
  type PlotrDocumentState,
  type PlotrLightingMoodId,
} from "./story-beat-types";
import {
  PLOTR_CAMERA_FRAMING_PRESETS,
  PLOTR_LIGHTING_MOOD_PRESETS,
  inferCutCameraFraming,
  inferCutLightingMood,
} from "./story-beat-visual-cut-renderer";

const VOICE_ROTATION: readonly VoiceCharacterPresetId[] = Object.freeze([
  "dramatic",
  "friendly",
  "passionate",
  "mystic",
  "artisan",
]);

function inferMotionSceneMood(
  genre: string,
  docMood: string,
  lightingMood: PlotrLightingMoodId,
  actionSummary: string,
): MotionSceneMood {
  const combined = `${genre} ${docMood} ${actionSummary}`;
  if (/액션|헌터|각성|전투|단검|돌진|공격/u.test(combined)) return "battle";
  if (/로맨스|설렘|연인|고백|재회|사랑|따뜻/u.test(combined)) return "romance";
  if (/스릴러|미스터리|비밀|단서|도플갱어|추리|녹음/u.test(combined)) return "mystery";
  if (/공포|저주|살인|어둠|비명/u.test(combined)) return "horror";
  if (/코미디|유쾌|개그/u.test(combined)) return "comedy";
  if (/이별|눈물|슬픔|그리움/u.test(combined)) return "sad";
  if (lightingMood === "neon-night" || lightingMood === "rain") return "tension";
  return "daily";
}

function inferMotionCameraMove(cut: PlotrCutCard): CameraMove {
  const framing = inferCutCameraFraming(cut);
  if (cut.effectLine === "speed" || /돌진|충격|폭발/u.test(cut.actionSummary)) {
    return "shake";
  }
  if (framing === "closeup") return "zoom-in";
  if (framing === "full") return "zoom-out";
  if (framing === "high-angle") return "pan-down";
  if (cut.cameraSide === "left") return "pan-right";
  if (cut.cameraSide === "right") return "pan-left";
  return "zoom-in";
}

function inferMotionTransition(cut: PlotrCutCard, cutIndex: number): CutTransition {
  if (cutIndex === 0) return "fade";
  if (cut.effectLine === "flash") return "flash";
  if (cut.effectLine === "speed") return "wipe-left";
  if (cut.effectLine === "fall") return "blur";
  return "cut";
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function buildCutMotionPreviewDataUrl(
  cut: PlotrCutCard,
  moodId: PlotrLightingMoodId,
): string {
  const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const framing = PLOTR_CAMERA_FRAMING_PRESETS[inferCutCameraFraming(cut)];
  const safeTitle = escapeXml(`구도 미리보기 · ${cut.sceneTitle} · ${framing.labelKo}`);
  const safeSummary = escapeXml(cut.actionSummary.slice(0, 42));
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540">',
    `<rect width="960" height="540" fill="${mood.skyTopOklch}" />`,
    `<rect y="340" width="960" height="200" fill="${mood.groundOklch}" />`,
    `<rect x="44" y="38" width="420" height="44" rx="12" fill="${mood.bubbleFillOklch}" opacity="0.9" />`,
    `<text x="64" y="67" font-family="sans-serif" font-size="22" font-weight="700" fill="${mood.bubbleInkOklch}">${safeTitle}</text>`,
    `<text x="56" y="454" font-family="sans-serif" font-size="24" font-weight="600" fill="${mood.inkOklch}">${safeSummary}</text>`,
    "</svg>",
  ].join("");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function mapExplicitSfxTextToCues(sfxText: string): readonly MotionSfxCue[] {
  const clean = sfxText.trim();
  if (!clean) return Object.freeze([]);
  if (/쾅|콰앙|챙/u.test(clean)) return Object.freeze([{ kind: "impact", atSeconds: 0.2 }]);
  if (/두근/u.test(clean)) return Object.freeze([{ kind: "heartbeat", atSeconds: 0.2 }]);
  if (/번쩍/u.test(clean)) return Object.freeze([{ kind: "bright", atSeconds: 0.15 }]);
  if (/드드득|휘이잉/u.test(clean)) return Object.freeze([{ kind: "dark", atSeconds: 0.25 }]);
  return Object.freeze([{ kind: "soft", atSeconds: 0.2 }]);
}

/**
 * 스토리 콘티 문서를 모션 웹툰 에디터가 바로 재생할 수 있는 정본 MotionEpisode로 변환한다.
 */
export function convertStoryDocumentToMotionEpisode(
  doc: PlotrDocumentState,
): MotionEpisode {
  const characters: MotionCharacter[] = [
    {
      id: "char-narrator",
      nameKo: "내레이터",
      nameEn: "Narrator",
      presetId: "narrator",
    },
  ];
  const charIdByName = new Map<string, string>();
  charIdByName.set("내레이터", "char-narrator");

  const ensureCharacter = (rawName: string): string => {
    const clean = rawName.trim();
    if (!clean) return "char-narrator";
    const existing = charIdByName.get(clean);
    if (existing) return existing;
    const index = characters.length;
    const id = `char-story-${index}`;
    characters.push({
      id,
      nameKo: clean,
      nameEn: clean,
      presetId: VOICE_ROTATION[(index - 1) % VOICE_ROTATION.length] ?? "dramatic",
    });
    charIdByName.set(clean, id);
    return id;
  };

  for (const asset of doc.assets) {
    if (asset.category === "character") {
      ensureCharacter(asset.name);
    }
  }
  for (const cut of doc.cuts) {
    for (const dlg of cut.dialogues) {
      if (dlg.kind === "speech" && dlg.speaker.trim()) {
        ensureCharacter(dlg.speaker);
      }
    }
  }

  const defaultDuration =
    doc.format === "promo-shorts" ? 2.5 : doc.format === "ai-drama" ? 4.5 : 4;

  const cuts: MotionCut[] = doc.cuts.map((cut, cutIndex) => {
    const moodId = inferCutLightingMood(
      cut,
      doc.helper.worldSettingNote,
      doc.helper.mood,
    );
    const durationSeconds = clampCutDuration(cut.durationSec ?? defaultDuration);
    const dialogues: DialogueLine[] = cut.dialogues
      .filter((dlg) => dlg.text.trim().length > 0)
      .map((dlg, dlgIndex) => ({
        id: `m-dlg-${cutIndex + 1}-${dlgIndex + 1}`,
        text: dlg.text.trim(),
        characterId:
          dlg.kind === "narration" ? "char-narrator" : ensureCharacter(dlg.speaker),
        startOffsetSeconds: Number(
          Math.min(durationSeconds - 0.5, 0.35 + dlgIndex * 1.4).toFixed(2),
        ),
      }));

    const autoSfx = buildCutSfxCues({
      dialogues: cut.dialogues.map((d) => d.text),
      moodHint: `${cut.emotionBeat} ${cut.sfxText} ${cut.actionSummary}`,
    });
    const explicitSfx = mapExplicitSfxTextToCues(cut.sfxText);
    const combinedSfx: MotionSfxCue[] = [];
    for (const cue of [...explicitSfx, ...autoSfx]) {
      if (!combinedSfx.some((existing) => existing.kind === cue.kind)) {
        combinedSfx.push({ kind: cue.kind, atSeconds: cue.atSeconds });
      }
    }

    return {
      id: `motion-${cut.id}`,
      imageUrl: cut.generatedImage ? validatedMotionSource(cut.generatedImage.dataUrl) : buildCutMotionPreviewDataUrl(cut, moodId),
      altKo: `${cut.sceneTitle}: ${cut.actionSummary}`,
      altEn: `Cut ${cut.orderIndex + 1}: ${cut.cameraShot}`,
      direction: {
        cameraMove: inferMotionCameraMove(cut),
        durationSeconds,
        intensity: clampIntensity(cut.tensionScore / 100),
      },
      transitionIn: inferMotionTransition(cut, cutIndex),
      bgm: {
        sceneMood: inferMotionSceneMood(
          doc.helper.genre,
          doc.helper.mood,
          moodId,
          cut.actionSummary,
        ),
        crossfadeSeconds: 1.5,
        duckingDb: -6,
      },
      dialogues,
      ...(combinedSfx.length > 0 ? { sfxCues: combinedSfx } : {}),
    };
  });

  return {
    id: `story-animatic-${crypto.randomUUID()}`,
    titleKo: doc.title.trim() || "스토리 애니매틱 초안",
    titleEn: `${doc.title.trim() || "Story"} Animatic`,
    characters,
    cuts,
  };
}

function validatedMotionSource(dataUrl: string): string {
  if (!isStoryRasterDataUrl(dataUrl)) throw new Error("원본 이미지 형식을 확인하지 못해 모션 인계를 중단했어요.");
  return dataUrl;
}

export interface MotionWebtoonHandoffResult {
  readonly episode: MotionEpisode;
  readonly saved: boolean;
  readonly href: string;
  readonly validationIssueCount: number;
}

/**
 * 현재 콘티를 모션 웹툰 로컬 저장소에 기록하고 이동 경로를 돌려준다.
 */
export async function handoffStoryToMotionWebtoon(
  doc: PlotrDocumentState,
  repository: Pick<typeof motionEpisodeDeviceRepository, "save"> = motionEpisodeDeviceRepository,
): Promise<MotionWebtoonHandoffResult> {
  const converted = convertStoryDocumentToMotionEpisode(doc);
  const episode = await rasterizeStoryMotionPreviews(doc, converted);
  const issues = validateMotionEpisode(episode);
  if (issues.length) throw new Error("모션 인계의 컷 이미지와 대사를 확인해 주세요.");
  await repository.save(episode);
  return {
    episode,
    saved: true,
    href: `/studio/motion-webtoon?deviceEpisode=${encodeURIComponent(episode.id)}`,
    validationIssueCount: issues.length,
  };
}

export interface SeparatedCutLayerSpec {
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly aspectExports: {
    readonly square1to1: { readonly width: 1080; readonly height: 1080; readonly ratio: "1:1" };
    readonly vertical9to16: { readonly width: 1080; readonly height: 1920; readonly ratio: "9:16" };
  };
  readonly layers: {
    readonly lineart: {
      readonly labelKo: "선화";
      readonly framing: string;
      readonly cameraShot: string;
      readonly effectLine: string;
      readonly panelBorderWidthPx: number;
      readonly cameraMoveCue?: string;
    };
    readonly baseColor: {
      readonly labelKo: "밑색";
      readonly lightingMoodKo: string;
      readonly skyTopOklch: string;
      readonly groundOklch: string;
      readonly artStyleKo: string;
      readonly referencedSwatches: readonly string[];
    };
    readonly speechBubbles: {
      readonly labelKo: "말풍선";
      readonly applied: boolean;
      readonly bubbleCount: number;
      readonly tailDirection: "left" | "center" | "right";
    };
    readonly dialogues: {
      readonly labelKo: "대사";
      readonly subtitleTimingLabel?: string;
      readonly lines: readonly {
        readonly speaker: string;
        readonly kind: "speech" | "narration";
        readonly text: string;
      }[];
    };
  };
}

export interface SeparatedLayerCutBundle {
  readonly schemaVersion: 1;
  readonly exportedAtIso: string;
  readonly projectId: string;
  readonly title: string;
  readonly format: PlotrDocumentState["format"];
  readonly formatLabelKo: string;
  readonly aspectRatioCode: string;
  readonly textConti: string;
  readonly cuts: readonly SeparatedCutLayerSpec[];
}

/**
 * 선화 · 밑색 · 말풍선 · 대사 4계층 분리 컷 번들과 1:1 / 9:16 메타데이터, 글콘티 TXT를 조합한다.
 */
export function buildSeparatedLayerCutBundle(
  doc: PlotrDocumentState,
): SeparatedLayerCutBundle {
  const assetById = new Map(doc.assets.map((asset) => [asset.id, asset]));
  const formatMeta = PLOTR_FORMAT_META[doc.format];

  const cuts: SeparatedCutLayerSpec[] = doc.cuts.map((cut) => {
    const framing = PLOTR_CAMERA_FRAMING_PRESETS[inferCutCameraFraming(cut)];
    const moodId = inferCutLightingMood(
      cut,
      doc.helper.worldSettingNote,
      doc.helper.mood,
    );
    const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
    const swatches = cut.referencedAssetIds
      .map((id) => assetById.get(id)?.swatchOklch)
      .filter((swatch): swatch is string => Boolean(swatch));

    return {
      cutId: cut.id,
      sceneTitle: cut.sceneTitle,
      aspectExports: {
        square1to1: { width: 1080, height: 1080, ratio: "1:1" },
        vertical9to16: { width: 1080, height: 1920, ratio: "9:16" },
      },
      layers: {
        lineart: {
          labelKo: "선화",
          framing: framing.labelKo,
          cameraShot: cut.cameraShot,
          effectLine: PLOTR_EFFECT_LINE_LABELS[cut.effectLine],
          panelBorderWidthPx: cut.panelBorderEnabled ? cut.panelBorderWidthPx : 0,
          ...(cut.cameraMoveCue ? { cameraMoveCue: cut.cameraMoveCue } : {}),
        },
        baseColor: {
          labelKo: "밑색",
          lightingMoodKo: mood.labelKo,
          skyTopOklch: mood.skyTopOklch,
          groundOklch: mood.groundOklch,
          artStyleKo: doc.artStyle.labelKo,
          referencedSwatches: swatches,
        },
        speechBubbles: {
          labelKo: "말풍선",
          applied: cut.bubblesApplied,
          bubbleCount: cut.dialogues.length,
          tailDirection: cut.cameraSide,
        },
        dialogues: {
          labelKo: "대사",
          ...(cut.subtitleTimingLabel
            ? { subtitleTimingLabel: cut.subtitleTimingLabel }
            : {}),
          lines: cut.dialogues.map((dlg) => ({
            speaker: dlg.kind === "narration" ? "나레이션" : dlg.speaker || "화자",
            kind: dlg.kind,
            text: dlg.text,
          })),
        },
      },
    };
  });

  return {
    schemaVersion: 1,
    exportedAtIso: new Date().toISOString(),
    projectId: doc.projectId,
    title: doc.title,
    format: doc.format,
    formatLabelKo: formatMeta.labelKo,
    aspectRatioCode: formatMeta.aspectRatioCode,
    textConti: exportPlotrTextConti(doc),
    cuts,
  };
}

export function serializeSeparatedLayerCutBundle(doc: PlotrDocumentState): string {
  return JSON.stringify(buildSeparatedLayerCutBundle(doc), null, 2);
}

export function buildSpeechPreviewText(doc: PlotrDocumentState): string {
  if (doc.cuts.length > 0) {
    return doc.cuts
      .map((cut) => {
        const lines = cut.dialogues.map((d) =>
          d.kind === "narration" ? d.text : `${d.speaker}, ${d.text}`,
        );
        return `${cut.sceneTitle}. ${cut.actionSummary}. ${lines.join(" ")}`;
      })
      .join(" ");
  }
  return doc.rawScript;
}

export function triggerStoryTextDownload(
  filename: string,
  content: string,
  mimeType = "application/json;charset=utf-8",
): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}
