import {
  CAMERA_LABELS_KO,
  scenarioNodeGraphDocumentSchema,
  MOOD_LABELS_KO,
  TIME_LABELS_KO,
  type ScenarioNodeGraphDocument,
  type ScenarioSceneNode,
  type SceneMoodTone,
  type SceneTimeOfDay,
} from "@toonstudio/contracts/scenario-node-pipeline";
import type { VoiceCharacterPresetId } from "@/shared/voice/voice-character-presets";

import {
  clampCutDuration,
  type CameraMove,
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

export function convertScenarioGraphToMotionEpisode(
  input: ScenarioNodeGraphDocument,
  renderedImages: Readonly<Record<string, string>> = {}
): MotionEpisode {
  const graph = scenarioNodeGraphDocumentSchema.parse(input);
  const characters: MotionCharacter[] = graph.characters.map(
    (character, index) => ({
      id: character.id,
      nameKo: character.name,
      nameEn: character.name,
      presetId: VOICE_POOL[index % VOICE_POOL.length] ?? "narrator",
    })
  );
  const fallbackCharacter = characters[0]?.id ?? "char-1";
  const characterIds = new Map(
    characters.map((character) => [character.nameKo, character.id])
  );
  const cuts: MotionCut[] = graph.scenes.flatMap((scene, sceneIndex) =>
    scene.cuts.map((cut, cutIndex) => {
      const shots = scene.shots.filter((shot) => shot.cutId === cut.id);
      const shot = shots[0];
      const take = shot?.retakes[shot.activeRetakeIndex];
      const turns = cutIndex === 0 ? scene.dialogues : [];
      const durationSeconds = clampCutDuration(
        Math.max(take?.durationSec ?? 5, turns.length * 2 + 2)
      );
      const cameraMove: CameraMove = take?.cameraMotion ?? "zoom-in";
      const transitionIn: CutTransition =
        sceneIndex === 0 && cutIndex === 0
          ? "fade"
          : scene.mood === "tense-battle"
          ? "flash"
          : "cut";
      const dialogues: DialogueLine[] = turns.map((dialogue, index) => ({
        id: `${cut.id}-dlg-${index + 1}`,
        text: dialogue.line.trim(),
        characterId: characterIds.get(dialogue.speaker) ?? fallbackCharacter,
        startOffsetSeconds: Number(
          (
            0.4 +
            (index * (durationSeconds - 0.9)) / Math.max(1, turns.length)
          ).toFixed(3)
        ),
      }));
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
        },
        transitionIn,
        bgm: {
          sceneMood: mapMoodToMotionMood(scene.mood),
          crossfadeSeconds: 1.5,
          duckingDb: -6,
        },
        dialogues,
      };
    })
  );
  return {
    id: `ep-${graph.projectId}`,
    titleKo: graph.title,
    titleEn: graph.title,
    characters,
    cuts,
  };
}
