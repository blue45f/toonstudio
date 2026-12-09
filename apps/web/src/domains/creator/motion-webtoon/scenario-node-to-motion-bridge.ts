import {
  CAMERA_LABELS_KO,
  comfyWorkflowTemplateIdSchema,
  MOOD_LABELS_KO,
  scenarioNodeGraphDocumentSchema,
  TIME_LABELS_KO,
  type ScenarioNodeGraphDocument,
  type ScenarioSceneNode,
  type SceneMoodTone,
  type SceneTimeOfDay,
} from "@toonstudio/contracts/scenario-node-pipeline";

import type { VoiceCharacterPresetId } from "@/shared/voice/voice-character-presets";

import {
  isBalloonSafeZoneMaskLayout,
  resolveNormalizedBalloonSafeZonePlacement,
  type BalloonSafeZoneMaskLayout,
} from "../ai/studio-comfy-balloon-safezone-mask";
import {
  clampCutDuration,
  type CameraMove,
  type CutProvenanceSummary,
  type CutTransition,
  type DialogueLine,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
} from "./motion-webtoon-model";

export { DEFAULT_SAMPLE_SCENARIO_TEXT } from "./scenario-node-sample";
export {
  loadSavedToneProfiles,
  saveCustomToneProfile,
} from "./scenario-node-storage";

const VOICE_POOL: readonly VoiceCharacterPresetId[] = [
  "narrator",
  "dramatic",
  "friendly",
  "artisan",
  "mystic",
  "passionate",
];

function mapMoodToMotionMood(mood: SceneMoodTone): MotionSceneMood {
  switch (mood) {
    case "tense-battle":
      return "battle";
    case "uneasy-dark":
      return "tension";
    case "warm-romantic":
      return "romance";
    case "melancholic":
      return "sad";
    case "mysterious":
      return "mystery";
    case "calm":
    default:
      return "daily";
  }
}

function resolveTimePalette(time: SceneTimeOfDay): {
  readonly skyTop: string;
  readonly skyBottom: string;
  readonly ground: string;
  readonly rim: string;
} {
  switch (time) {
    case "night":
      return {
        skyTop: "hsl(228 48% 11%)",
        skyBottom: "hsl(236 38% 20%)",
        ground: "hsl(226 32% 14%)",
        rim: "hsl(198 86% 66%)",
      };
    case "sunset":
      return {
        skyTop: "hsl(18 68% 30%)",
        skyBottom: "hsl(34 82% 52%)",
        ground: "hsl(20 35% 18%)",
        rim: "hsl(42 95% 72%)",
      };
    case "dawn":
      return {
        skyTop: "hsl(216 44% 24%)",
        skyBottom: "hsl(196 55% 46%)",
        ground: "hsl(215 28% 18%)",
        rim: "hsl(186 80% 74%)",
      };
    case "indoor":
      return {
        skyTop: "hsl(32 24% 24%)",
        skyBottom: "hsl(35 28% 34%)",
        ground: "hsl(28 20% 18%)",
        rim: "hsl(40 80% 68%)",
      };
    case "day":
    default:
      return {
        skyTop: "hsl(204 68% 42%)",
        skyBottom: "hsl(198 72% 68%)",
        ground: "hsl(208 24% 24%)",
        rim: "hsl(48 96% 76%)",
      };
  }
}

function escapeXml(text: string): string {
  const valid = Array.from(text, (character) => {
    const point = character.codePointAt(0) ?? 0xfffd;
    return point === 9 ||
      point === 10 ||
      point === 13 ||
      (point >= 0x20 && point <= 0xd7ff) ||
      (point >= 0xe000 && point <= 0xfffd) ||
      (point >= 0x10000 && point <= 0x10ffff)
      ? character
      : "\ufffd";
  }).join("");
  return valid
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function svgText(value: string, limit: number): string {
  return escapeXml(Array.from(value).slice(0, limit).join(""));
}

export function renderSceneStoryboardSvgDataUrl(
  graph: ScenarioNodeGraphDocument,
  scene: ScenarioSceneNode
): string {
  const palette = resolveTimePalette(scene.timeOfDay);
  const cut = scene.cuts[0];
  const shot = scene.shots[0];
  const activeRetake =
    shot?.retakes[shot.activeRetakeIndex] ?? shot?.retakes[0];
  const cast = graph.characters.filter((c) =>
    scene.characterIds.includes(c.id)
  );
  const castLabel =
    cast.map((c) => `${c.name}(#${c.consistencySeed})`).join(" · ") ||
    "주연 고정 시드";
  const camKo = cut ? CAMERA_LABELS_KO[cut.cameraRule] : "표준 미디엄 샷";
  const timeKo = TIME_LABELS_KO[scene.timeOfDay];
  const moodKo = MOOD_LABELS_KO[scene.mood];
  const retakeBadge = activeRetake
    ? `테이크 ${activeRetake.versionIndex + 1}/${shot?.retakes.length ?? 1} · ${
        activeRetake.cameraMotion
      }`
    : "기본 테이크";
  const headline = svgText(
    `S#${scene.sceneNumber} · ${scene.locationName}`,
    42
  );
  const subline = svgText(`${timeKo} · ${moodKo} · ${camKo}`, 58);
  const actionPreview = svgText(scene.actionLines[0] ?? scene.title, 56);
  const dlgPreview = scene.dialogues[0]
    ? svgText(`${scene.dialogues[0].speaker}: "${scene.dialogues[0].line}"`, 56)
    : svgText(castLabel, 56);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${palette.skyTop}"/>
        <stop offset="72%" stop-color="${palette.skyBottom}"/>
        <stop offset="100%" stop-color="${palette.ground}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="450" fill="url(#bg)"/>
    <rect x="28" y="24" width="744" height="402" rx="18" fill="none" stroke="${
      palette.rim
    }" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="10 6"/>
    <circle cx="660" cy="96" r="42" fill="${palette.rim}" fill-opacity="0.28"/>
    <path d="M 0 336 L 260 278 L 520 318 L 800 264 L 800 450 L 0 450 Z" fill="${
      palette.ground
    }" fill-opacity="0.88"/>
    <g fill="hsl(0 0% 100%)" fill-opacity="0.92">
      <circle cx="290" cy="242" r="34" stroke="${
        palette.rim
      }" stroke-width="3" fill="hsl(222 28% 18%)"/>
      <rect x="252" y="282" width="76" height="96" rx="22" stroke="${
        palette.rim
      }" stroke-width="2.5" fill="hsl(222 28% 16%)"/>
      ${
        cast.length > 1
          ? `<circle cx="480" cy="252" r="31" stroke="${palette.rim}" stroke-width="2.5" fill="hsl(222 24% 20%)"/>
             <rect x="445" y="289" width="70" height="89" rx="20" stroke="${palette.rim}" stroke-width="2" fill="hsl(222 24% 18%)"/>`
          : ""
      }
    </g>
    <rect x="44" y="40" width="520" height="66" rx="12" fill="hsl(224 35% 10%)" fill-opacity="0.76"/>
    <text x="60" y="68" fill="hsl(0 0% 98%)" font-family="Pretendard, sans-serif" font-size="20" font-weight="700">${headline}</text>
    <text x="60" y="93" fill="${
      palette.rim
    }" font-family="Pretendard, sans-serif" font-size="14" font-weight="600">${subline}</text>
    <rect x="578" y="40" width="176" height="36" rx="10" fill="hsl(224 35% 10%)" fill-opacity="0.82"/>
    <text x="592" y="63" fill="hsl(0 0% 96%)" font-family="Pretendard, sans-serif" font-size="13" font-weight="600">${escapeXml(
      retakeBadge
    )}</text>
    <rect x="44" y="344" width="712" height="68" rx="12" fill="hsl(224 38% 9%)" fill-opacity="0.82"/>
    <text x="62" y="371" fill="hsl(0 0% 95%)" font-family="Pretendard, sans-serif" font-size="15" font-weight="600">${actionPreview}</text>
    <text x="62" y="396" fill="${
      palette.rim
    }" font-family="Pretendard, sans-serif" font-size="14">${dlgPreview}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export interface ScenarioMotionBridgeOptions {
  readonly cutProvenance?: Readonly<Record<string, CutProvenanceSummary>>;
  readonly cutSafeZones?: Readonly<Record<string, BalloonSafeZoneMaskLayout>>;
}

export const MAX_SINGLE_BREATH_DIALOGUE_SECONDS = 4.5;

export function estimateSingleBreathSpeechSeconds(line: string): number {
  const nonSpaceChars = line.replace(/\s+/gu, "").length;
  const raw = 0.8 + nonSpaceChars * 0.11;
  return Number(Math.min(MAX_SINGLE_BREATH_DIALOGUE_SECONDS, Math.max(1.2, raw)).toFixed(2));
}

function inferDefaultBalloonSafeZone(
  turnCount: number,
  explicit?: BalloonSafeZoneMaskLayout,
): BalloonSafeZoneMaskLayout {
  if (explicit && isBalloonSafeZoneMaskLayout(explicit)) return explicit;
  if (turnCount >= 2) return "dual-diagonal";
  if (turnCount === 1) return "top-right-lead";
  return "none";
}

export function convertScenarioGraphToMotionEpisode(
  input: ScenarioNodeGraphDocument,
  renderedImages: Readonly<Record<string, string>> = {},
  options: ScenarioMotionBridgeOptions = {},
): MotionEpisode {
  const graph = scenarioNodeGraphDocumentSchema.parse(input);
  const characters: MotionCharacter[] = graph.characters.map(
    (character, index) => ({
      id: character.id,
      nameKo: character.name,
      nameEn: character.name,
      presetId: VOICE_POOL[index % VOICE_POOL.length] ?? "narrator",
    }),
  );
  const fallbackCharacter = characters[0]?.id ?? "char-1";
  const characterIds = new Map(
    characters.map((character) => [character.nameKo, character.id]),
  );
  const cuts: MotionCut[] = graph.scenes.flatMap((scene, sceneIndex) =>
    scene.cuts.map((cut, cutIndex) => {
      const shots = scene.shots.filter((shot) => shot.cutId === cut.id);
      const shot = shots[0];
      const take = shot?.retakes[shot.activeRetakeIndex];
      const turns = cutIndex === 0 ? scene.dialogues : [];
      const speechBudgets = turns.map((turn) =>
        estimateSingleBreathSpeechSeconds(turn.line),
      );
      const totalSpeechSec = speechBudgets.reduce(
        (sum, sec) => sum + sec + 0.25,
        0.6,
      );
      const durationSeconds = clampCutDuration(
        Math.max(take?.durationSec ?? 5, Math.ceil(totalSpeechSec), turns.length * 2 + 2),
      );
      const cameraMove: CameraMove = take?.cameraMotion ?? "zoom-in";
      const transitionIn: CutTransition =
        sceneIndex === 0 && cutIndex === 0
          ? "fade"
          : scene.mood === "tense-battle"
            ? "flash"
            : "cut";

      let cursorSec = 0.35;
      const dialogues: DialogueLine[] = turns.map((dialogue, index) => {
        const budget = speechBudgets[index] ?? 1.6;
        const startOffsetSeconds = Number(
          Math.min(Math.max(0.2, durationSeconds - 0.8), cursorSec).toFixed(3),
        );
        cursorSec += budget + 0.25;
        return {
          id: `${cut.id}-dlg-${index + 1}`,
          text: dialogue.line.trim(),
          characterId: characterIds.get(dialogue.speaker) ?? fallbackCharacter,
          startOffsetSeconds,
        };
      });

      const safeZoneLayout = inferDefaultBalloonSafeZone(
        turns.length,
        options.cutSafeZones?.[cut.id],
      );
      const balloonSafeZone =
        resolveNormalizedBalloonSafeZonePlacement(safeZoneLayout);
      const provenance = options.cutProvenance?.[cut.id];

      return {
        id: `${cut.id}-motion-cut`,
        imageUrl:
          renderedImages[cut.id] ??
          renderSceneStoryboardSvgDataUrl(graph, {
            ...scene,
            cuts: [cut],
            shots,
          }),
        altKo: `씬 ${scene.sceneNumber} · 컷 ${cut.order} (${scene.locationName}) 콘티`,
        altEn: `Scene ${scene.sceneNumber}, cut ${cut.order} (${scene.locationName}) storyboard`,
        direction: {
          cameraMove,
          durationSeconds,
          intensity: scene.mood === "tense-battle" ? 0.78 : 0.52,
          ...(safeZoneLayout !== "none"
            ? {
                focusStart: balloonSafeZone.subjectFocus,
                focusEnd: balloonSafeZone.subjectFocus,
              }
            : {}),
        },
        transitionIn,
        bgm: {
          sceneMood: mapMoodToMotionMood(scene.mood),
          crossfadeSeconds: 1.5,
          duckingDb: -6,
        },
        dialogues,
        balloonSafeZone,
        ...(provenance ? { provenance } : {}),
      };
    }),
  );
  return {
    id: `ep-${graph.projectId}`,
    titleKo: graph.title,
    titleEn: graph.title,
    characters,
    cuts,
  };
}

function formatSubRipTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function serializeDubbingCuesToSubRipSrt(
  cues: readonly {
    readonly speakerName: string;
    readonly startSeconds: number;
    readonly endSeconds: number;
    readonly localizedScript: string;
  }[],
): string {
  if (cues.length === 0) return "";
  return (
    cues
      .map((cue, index) => {
        const start = formatSubRipTimestamp(cue.startSeconds);
        const end = formatSubRipTimestamp(
          Math.max(cue.startSeconds + 0.5, cue.endSeconds),
        );
        const speaker = cue.speakerName.trim();
        const line = speaker
          ? `[${speaker}] ${cue.localizedScript.trim()}`
          : cue.localizedScript.trim();
        return `${index + 1}\r\n${start} --> ${end}\r\n${line}`;
      })
      .join("\r\n\r\n") + "\r\n"
  );
}

export interface ScenarioGraphProvenanceBundle {
  readonly schema: "toonstudio.scenario-graph-bundle/1";
  readonly exportedAtIso: string;
  readonly graph: ScenarioNodeGraphDocument;
  readonly cutProvenance: Readonly<Record<string, CutProvenanceSummary>>;
  readonly cutSafeZones: Readonly<Record<string, BalloonSafeZoneMaskLayout>>;
}

export function serializeScenarioGraphWithProvenanceBundle(params: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly cutProvenance?: Readonly<Record<string, CutProvenanceSummary>>;
  readonly cutSafeZones?: Readonly<Record<string, BalloonSafeZoneMaskLayout>>;
  readonly exportedAtIso?: string;
}): string {
  const cutProvenance = params.cutProvenance ?? {};
  const cutSafeZones = params.cutSafeZones ?? {};
  if (
    Object.keys(cutProvenance).length === 0 &&
    Object.keys(cutSafeZones).length === 0
  ) {
    return JSON.stringify(params.graph, null, 2);
  }
  const bundle: ScenarioGraphProvenanceBundle = {
    schema: "toonstudio.scenario-graph-bundle/1",
    exportedAtIso: params.exportedAtIso ?? new Date().toISOString(),
    graph: params.graph,
    cutProvenance,
    cutSafeZones,
  };
  return JSON.stringify(bundle, null, 2);
}

export function parseScenarioGraphOrProvenanceBundle(rawJson: string): {
  readonly graph: ScenarioNodeGraphDocument;
  readonly cutProvenance: Readonly<Record<string, CutProvenanceSummary>>;
  readonly cutSafeZones: Readonly<Record<string, BalloonSafeZoneMaskLayout>>;
} {
  const parsed: unknown = JSON.parse(rawJson);
  if (
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    (parsed as Record<string, unknown>).schema ===
      "toonstudio.scenario-graph-bundle/1"
  ) {
    const obj = parsed as Record<string, unknown>;
    const graph = scenarioNodeGraphDocumentSchema.parse(obj.graph);
    const rawProv =
      obj.cutProvenance && typeof obj.cutProvenance === "object"
        ? (obj.cutProvenance as Record<string, unknown>)
        : {};
    const cutProvenance: Record<string, CutProvenanceSummary> = {};
    for (const [cutId, entry] of Object.entries(rawProv)) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const tpl = comfyWorkflowTemplateIdSchema.safeParse(item.templateId);
      if (
        tpl.success &&
        typeof item.seed === "number" &&
        Number.isFinite(item.seed) &&
        typeof item.checkpointName === "string"
      ) {
        cutProvenance[cutId] = {
          templateId: tpl.data,
          seed: Math.max(0, Math.trunc(item.seed)),
          checkpointName: item.checkpointName.slice(0, 160),
          ...(typeof item.controlNetName === "string"
            ? { controlNetName: item.controlNetName.slice(0, 160) }
            : {}),
          ...(typeof item.imageContentHash === "string"
            ? { imageContentHash: item.imageContentHash.slice(0, 128) }
            : {}),
          ...(typeof item.commercialRightsVerified === "boolean"
            ? { commercialRightsVerified: item.commercialRightsVerified }
            : {}),
        };
      }
    }
    const rawSafe =
      obj.cutSafeZones && typeof obj.cutSafeZones === "object"
        ? (obj.cutSafeZones as Record<string, unknown>)
        : {};
    const cutSafeZones: Record<string, BalloonSafeZoneMaskLayout> = {};
    for (const [cutId, layout] of Object.entries(rawSafe)) {
      if (isBalloonSafeZoneMaskLayout(layout)) cutSafeZones[cutId] = layout;
    }
    return { graph, cutProvenance, cutSafeZones };
  }
  return {
    graph: scenarioNodeGraphDocumentSchema.parse(parsed),
    cutProvenance: {},
    cutSafeZones: {},
  };
}
