import { clampCutDuration } from "../motion-webtoon/motion-webtoon-model";
import {
  createEmptyStudioWriterRoomDocument,
  type StudioWriterRoomBeat,
  type StudioWriterRoomDialogue,
  type StudioWriterRoomDocument,
  type StudioWriterRoomPanel,
  type StudioWriterRoomScene,
  type StudioWriterRoomSfx,
} from "../studio-writer-room";

export interface BidirectionalStoryPanel {
  readonly cutNumber: number;
  readonly caption: string;
  readonly sceneTag: string;
  readonly speaker: string;
  readonly dialogue: string;
  readonly sfx?: string;
  readonly shot?: string;
  readonly cameraAngle?: string;
  readonly dwellSeconds?: number;
}

export function safeStorySlugId(prefix: string, index: number, raw?: string): string {
  const cleaned = (raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 32);
  return cleaned ? `${prefix}-${index + 1}-${cleaned}` : `${prefix}-${index + 1}`;
}

export function normalizeStoryPanel(panel: BidirectionalStoryPanel, index: number): BidirectionalStoryPanel {
  const cutNumber =
    Number.isFinite(panel.cutNumber) && panel.cutNumber > 0 ? Math.floor(panel.cutNumber) : index + 1;
  return {
    cutNumber,
    caption: panel.caption.trim() || `${cutNumber}번째 장면의 시선이 닿는 순간이다.`,
    sceneTag: panel.sceneTag.trim() || "실내 · 낮",
    speaker: panel.speaker.trim() || "주인공",
    dialogue: panel.dialogue.trim(),
    ...(panel.sfx?.trim() ? { sfx: panel.sfx.trim() } : {}),
    shot: panel.shot?.trim() || (index === 0 ? "WS" : index % 2 === 1 ? "MCU" : "CU"),
    cameraAngle:
      panel.cameraAngle?.trim() ||
      (index === 0 ? "아이레벨 35mm" : index % 2 === 1 ? "바스트 50mm" : "클로즈업 85mm"),
    dwellSeconds: clampCutDuration(panel.dwellSeconds ?? (panel.dialogue.trim() ? 4.5 : 3.5)),
  };
}

export function writerRoomToBidirectionalPanels(doc: StudioWriterRoomDocument): BidirectionalStoryPanel[] {
  const sceneById = new Map(doc.stages.scenes.items.map((scene) => [scene.id, scene]));
  const dialoguesByPanel = new Map<string, StudioWriterRoomDialogue[]>();
  for (const d of doc.stages["dialogue-sfx"].dialogue) {
    const list = dialoguesByPanel.get(d.panelId) ?? [];
    list.push(d);
    dialoguesByPanel.set(d.panelId, list);
  }
  const sfxByPanel = new Map<string, StudioWriterRoomSfx[]>();
  for (const s of doc.stages["dialogue-sfx"].sfx) {
    const list = sfxByPanel.get(s.panelId) ?? [];
    list.push(s);
    sfxByPanel.set(s.panelId, list);
  }

  const sortedPanels = [...doc.stages["panel-plan"].items].sort((a, b) => a.order - b.order);
  if (sortedPanels.length === 0) {
    return doc.stages.scenes.items
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((scene, index) =>
        normalizeStoryPanel(
          {
            cutNumber: index + 1,
            caption: scene.summary || scene.heading,
            sceneTag: [scene.location, scene.time].filter(Boolean).join(" · ") || scene.heading,
            speaker: scene.characterIds[0] || "내레이션",
            dialogue: "",
            shot: index === 0 ? "WS" : "MS",
          },
          index,
        ),
      );
  }

  return sortedPanels.map((panel, index) => {
    const scene = sceneById.get(panel.sceneId);
    const panelDialogues = (dialoguesByPanel.get(panel.id) ?? []).sort((a, b) => a.order - b.order);
    const firstDialogue = panelDialogues[0];
    const panelSfx = (sfxByPanel.get(panel.id) ?? []).sort((a, b) => a.order - b.order)[0];
    const sceneTag = scene
      ? [scene.location, scene.time].filter(Boolean).join(" · ") || scene.heading
      : "장면 전환";
    return normalizeStoryPanel(
      {
        cutNumber: index + 1,
        caption: panel.action,
        sceneTag,
        speaker: firstDialogue?.characterId || panel.characterIds[0] || "주인공",
        dialogue: panelDialogues.map((d) => d.text).filter(Boolean).join(" "),
        ...(panelSfx?.customText ? { sfx: panelSfx.customText } : {}),
        shot: panel.shot || "MS",
      },
      index,
    );
  });
}

export function parseStoryOrMarkupToBidirectionalPanels(rawText: string): BidirectionalStoryPanel[] {
  const lines = rawText
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    return [
      normalizeStoryPanel(
        {
          cutNumber: 1,
          caption: "비 내리는 골목 어귀에서 낡은 신호등이 깜박인다.",
          sceneTag: "골목 앞 · 밤",
          speaker: "서연",
          dialogue: "오늘 밤엔 기어코 답을 듣고 말겠어.",
          sfx: "빗소리",
        },
        0,
      ),
    ];
  }

  const cutBlocks: BidirectionalStoryPanel[] = [];
  let activeSceneTag = "주요 무대 · 현재";
  let currentCut: { -readonly [K in keyof BidirectionalStoryPanel]?: BidirectionalStoryPanel[K] } | null = null;
  const hasExplicitCuts = lines.some((item) => /^\[컷\s*\d+/u.test(item));

  const flushCut = () => {
    if (!currentCut) return;
    cutBlocks.push(
      normalizeStoryPanel(
        {
          cutNumber: cutBlocks.length + 1,
          caption: currentCut.caption || activeSceneTag,
          sceneTag: currentCut.sceneTag || activeSceneTag,
          speaker: currentCut.speaker || "내레이션",
          dialogue: currentCut.dialogue || "",
          ...(currentCut.sfx ? { sfx: currentCut.sfx } : {}),
          ...(currentCut.shot ? { shot: currentCut.shot } : {}),
        },
        cutBlocks.length,
      ),
    );
    currentCut = null;
  };

  for (const line of lines) {
    const cutMatch = line.match(/^\[컷\s*(\d+)(?:\s*·\s*([^\]]+))?\]\s*(.*)$/u);
    if (cutMatch) {
      flushCut();
      currentCut = {
        sceneTag: activeSceneTag,
        ...(cutMatch[2]?.trim() ? { shot: cutMatch[2].trim() } : {}),
        caption: (cutMatch[3] ?? "").trim(),
      };
      continue;
    }
    const sceneMatch = line.match(/^(?:INT\.|EXT\.|#\s*장면|\[장면\])\s*(.+)$/iu);
    if (sceneMatch) {
      activeSceneTag = sceneMatch[1].trim();
      continue;
    }
    const sfxMatch = line.match(/^(?:SFX|효과음)\s*:\s*(.+)$/iu);
    if (sfxMatch) {
      if (!currentCut) currentCut = { sceneTag: activeSceneTag };
      currentCut.sfx = sfxMatch[1].trim();
      continue;
    }
    const speakerMatch = line.match(/^([^:：""']{1,16})\s*:\s*[""「]?(.+?)[""」]?$/u);
    if (speakerMatch) {
      if (!currentCut) {
        currentCut = { sceneTag: activeSceneTag, caption: `${speakerMatch[1].trim()} 쪽으로 시선이 모인다.` };
      }
      currentCut.speaker = speakerMatch[1].trim();
      currentCut.dialogue = speakerMatch[2].trim();
      if (!hasExplicitCuts) flushCut();
      continue;
    }
    const quotedMatch = line.match(/^[""「](.+)[""」]$/u);
    if (quotedMatch) {
      if (!currentCut) currentCut = { sceneTag: activeSceneTag, caption: "팽팽한 침묵을 깨는 목소리가 울린다." };
      currentCut.speaker = currentCut.speaker || "화자";
      currentCut.dialogue = quotedMatch[1].trim();
      if (!hasExplicitCuts) flushCut();
      continue;
    }
    if (currentCut) {
      currentCut.caption = [currentCut.caption, line].filter(Boolean).join(" ");
    } else {
      cutBlocks.push(
        normalizeStoryPanel(
          { cutNumber: cutBlocks.length + 1, caption: line, sceneTag: activeSceneTag, speaker: "서연", dialogue: "" },
          cutBlocks.length,
        ),
      );
    }
  }
  flushCut();
  return cutBlocks.length > 0 ? cutBlocks : parseStoryOrMarkupToBidirectionalPanels("");
}

export function buildWriterRoomFromStoryPanels(
  title: string,
  genre: string,
  panels: readonly BidirectionalStoryPanel[],
): StudioWriterRoomDocument {
  const doc = createEmptyStudioWriterRoomDocument();
  const characterNames = Array.from(new Set(panels.map((p) => p.speaker).filter((s) => s && s !== "내레이션")));
  const charIds = characterNames.map((name, idx) => safeStorySlugId("char", idx, name));
  const charIdByName = new Map(characterNames.map((name, idx) => [name, charIds[idx]]));

  const beats: StudioWriterRoomBeat[] = panels.map((panel, idx) => ({
    id: `beat-${idx + 1}`,
    order: idx,
    title: `${panel.cutNumber}컷 · ${panel.sceneTag}`,
    summary: panel.caption,
    characterIds: charIdByName.get(panel.speaker) ? [charIdByName.get(panel.speaker)!] : [],
  }));

  const scenes: StudioWriterRoomScene[] = [];
  const sceneIdByTag = new Map<string, string>();
  for (const [idx, panel] of panels.entries()) {
    if (sceneIdByTag.has(panel.sceneTag)) continue;
    const id = `scene-${scenes.length + 1}`;
    sceneIdByTag.set(panel.sceneTag, id);
    const [locationPart, timePart] = panel.sceneTag.split("·").map((part) => part.trim());
    scenes.push({
      id,
      order: scenes.length,
      beatIds: [`beat-${idx + 1}`],
      heading: panel.sceneTag,
      summary: panel.caption,
      location: locationPart || panel.sceneTag,
      time: timePart || "낮",
      characterIds: charIdByName.get(panel.speaker) ? [charIdByName.get(panel.speaker)!] : [],
    });
  }

  const roomPanels: StudioWriterRoomPanel[] = [];
  const dialogues: StudioWriterRoomDialogue[] = [];
  const sfxItems: StudioWriterRoomSfx[] = [];
  panels.forEach((panel, idx) => {
    const panelId = `panel-${idx + 1}`;
    const charId = charIdByName.get(panel.speaker) ?? null;
    roomPanels.push({
      id: panelId,
      order: idx,
      sceneId: sceneIdByTag.get(panel.sceneTag) ?? "scene-1",
      shot: panel.shot || "MS",
      action: panel.caption,
      characterIds: charId ? [charId] : [],
    });
    if (panel.dialogue) {
      dialogues.push({ id: `dlg-${dialogues.length + 1}`, order: dialogues.length, panelId, characterId: charId, text: panel.dialogue });
    }
    if (panel.sfx) {
      sfxItems.push({
        id: `sfx-${sfxItems.length + 1}`,
        order: sfxItems.length,
        panelId,
        presetId: null,
        customText: panel.sfx,
        style: { emphasis: "strong", scale: "medium" },
      });
    }
  });

  return {
    ...doc,
    stages: {
      premise: { text: `${title} (${genre}) — ${panels[0]?.caption ?? ""}`.slice(0, 12_000), characterIds: charIds },
      synopsis: { text: panels.map((p) => p.caption).join(" ").slice(0, 12_000), characterIds: charIds },
      "episode-outline": { title: `${title} · 에피소드 초안`, summary: `${panels.length}개 컷 중심 전개`, characterIds: charIds },
      beats: { items: beats },
      scenes: { items: scenes },
      "panel-plan": { items: roomPanels },
      "dialogue-sfx": { dialogue: dialogues, sfx: sfxItems },
    },
    completion: {
      premise: true,
      synopsis: true,
      "episode-outline": true,
      beats: beats.length > 0,
      scenes: scenes.length > 0,
      "panel-plan": roomPanels.length > 0,
      "dialogue-sfx": dialogues.length > 0 || sfxItems.length > 0,
    },
  };
}
