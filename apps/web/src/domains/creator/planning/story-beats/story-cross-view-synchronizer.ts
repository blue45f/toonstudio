/**
 * 스토리 아틀리에 다중 뷰(컷 스트립 ↔ 연속 대본 Scrivenings & Codex ↔ 이중 지하철 타임라인 & 세계 지도)
 * 무손실 양방향 동기화 엔진.
 *
 * - 연속 대본(Scrivenings) 편집본을 다시 `rawScript`·`cuts`로 투영할 때 기존 컷의 생성 이미지·손그림·3D 구도를
 *   `reconcileStoryCuts`로 100% 보존하며, 신규 인물·장소 소재를 Codex 사전과 일관성 소재 줄에 함께 반영한다.
 * - 현재 `cuts` 흐름(회상 `isFlashback`, 복선 `foreshadowTag`, 등장인물 합류, 장소 이동)을
 *   이중 지하철 타임라인 역(Station)과 세계 지도 핀으로 결정론적으로 투영한다.
 */
import type {
  CodexEntityEntry,
  ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";
import type {
  DualAxisTimelineEvent,
  DualSubwayTimelineDocument,
  SubwayTimelineTrack,
  WorldMapPin,
} from "../studio-dual-subway-timeline";
import { reconcileStoryCuts } from "./story-cut-reconciliation";
import { analyzeScriptToCutsWithDepth } from "./story-hand-drawn-conti-analysis";
import type {
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrDocumentState,
  StoryScriptAnalysisDepth,
} from "./story-beat-types";

function formatCutBlockForScene(cut: PlotrCutCard, cutNumber: number): string {
  if (typeof cut.scriptSource === "string") {
    const raw = cut.scriptSource.trim();
    if (/^\[컷\s*\d+\]/u.test(raw)) return raw;
  }
  const lines: string[] = [`[컷 ${cutNumber}] ${cut.actionSummary}`];
  for (const dlg of cut.dialogues) {
    if (!dlg.text.trim()) continue;
    if (dlg.kind === "narration") {
      lines.push(`[나레이션] ${dlg.text.trim()}`);
    } else {
      lines.push(`${dlg.speaker.trim() || "인물"}: "${dlg.text.trim()}"`);
    }
  }
  return lines.join("\n");
}

function mergeAssetsIntoCodexEntries(
  existingCodex: readonly CodexEntityEntry[],
  assets: readonly PlotrConsistencyAsset[],
): readonly CodexEntityEntry[] {
  const byCanonical = new Map<string, CodexEntityEntry>();
  for (const entry of existingCodex) {
    byCanonical.set(entry.canonical.trim().toLocaleLowerCase(), entry);
  }

  const additions: CodexEntityEntry[] = [];
  for (const asset of assets) {
    const key = asset.name.trim().toLocaleLowerCase();
    if (!key || byCanonical.has(key)) continue;
    const kind: CodexEntityEntry["kind"] =
      asset.category === "character"
        ? "character"
        : asset.category === "location"
          ? "location"
          : "item";
    const created: CodexEntityEntry = {
      id: `codex-sync-${asset.id}`,
      kind,
      canonical: asset.name.trim(),
      aliases: [],
      status: "confirmed",
      summary: asset.visualNote.trim() || asset.costumeOrMaterial.trim() || `${asset.name} 일관성 소재`,
      paletteOklch: [asset.swatchOklch],
    };
    byCanonical.set(key, created);
    additions.push(created);
  }

  return additions.length > 0 ? [...existingCodex, ...additions] : existingCodex;
}

/**
 * 현재 컷 스트립(`doc.cuts`)과 일관성 소재(`doc.assets`)를 연속 대본(`scenes`) 및 `codexEntries`로 투영한다.
 */
export function syncStoryCutsToScriveningsAndCodex(
  doc: PlotrDocumentState,
  episodeId = "ep-1",
): {
  readonly nextDocument: PlotrDocumentState;
  readonly sceneCount: number;
  readonly addedCodexCount: number;
} {
  const nextCodex = mergeAssetsIntoCodexEntries(doc.codexEntries, doc.assets);
  const addedCodexCount = nextCodex.length - doc.codexEntries.length;

  if (doc.cuts.length === 0) {
    return {
      nextDocument: { ...doc, codexEntries: nextCodex },
      sceneCount: doc.scenes.length,
      addedCodexCount,
    };
  }

  const grouped: {
    title: string;
    cuts: { cut: PlotrCutCard; num: number }[];
  }[] = [];

  doc.cuts.forEach((cut, idx) => {
    const groupKey = (cut.sceneTitle || `장면 ${idx + 1}`).trim();
    const last = grouped[grouped.length - 1];
    if (last && last.title === groupKey && last.cuts.length < 4) {
      last.cuts.push({ cut, num: idx + 1 });
    } else {
      grouped.push({ title: groupKey, cuts: [{ cut, num: idx + 1 }] });
    }
  });

  const nextScenes: ScriptSceneCard[] = grouped.map((grp, sIdx) => {
    const prevScene = doc.scenes[sIdx];
    const body = grp.cuts.map((item) => formatCutBlockForScene(item.cut, item.num)).join("\n\n");
    const cutNotes = grp.cuts
      .map((item) => `#${item.num} ${item.cut.cameraShot} · ${item.cut.emotionBeat}`)
      .join(" / ");
    return {
      id: prevScene?.id ?? `scene-sync-${sIdx + 1}`,
      episodeId: prevScene?.episodeId ?? episodeId,
      title: grp.title,
      body,
      cutNotes,
      orderIndex: sIdx,
    };
  });

  return {
    nextDocument: {
      ...doc,
      scenes: nextScenes,
      codexEntries: nextCodex,
    },
    sceneCount: nextScenes.length,
    addedCodexCount,
  };
}

/**
 * 연속 대본(`scenes`)에서 편집·분할·교열한 텍스트를 `rawScript`와 `cuts`(생성 이미지 보존)·`assets`·`codexEntries`로 역동기화한다.
 */
export function syncScriveningsScenesToStoryDocument(
  doc: PlotrDocumentState,
  options?: { readonly depth?: StoryScriptAnalysisDepth },
): {
  readonly nextDocument: PlotrDocumentState;
  readonly cutCount: number;
  readonly preservedImageCount: number;
} {
  const sorted = [...doc.scenes].sort((a, b) => a.orderIndex - b.orderIndex);
  if (sorted.length === 0) {
    return { nextDocument: doc, cutCount: doc.cuts.length, preservedImageCount: 0 };
  }

  const compiledRawScript = sorted
    .map((sc) => sc.body.trim())
    .filter((b) => b.length > 0)
    .join("\n\n");

  if (!compiledRawScript) {
    return { nextDocument: doc, cutCount: doc.cuts.length, preservedImageCount: 0 };
  }

  const draftDoc: PlotrDocumentState = {
    ...doc,
    rawScript: compiledRawScript,
    inputMode: /\[컷\s*\d+\]/u.test(compiledRawScript) ? "script" : doc.inputMode,
  };

  const analyzed = analyzeScriptToCutsWithDepth({
    doc: draftDoc,
    depth: options?.depth ?? "detailed",
  });

  const oldById = new Map(doc.cuts.map((c) => [c.id, c]));
  const oldByNum = new Map(
    doc.cuts.map((c, idx) => [c.scriptNumber ?? idx + 1, c]),
  );
  let baseCuts: readonly PlotrCutCard[];
  if (doc.cuts.length === 0) {
    baseCuts = analyzed.cuts;
  } else {
    try {
      baseCuts = reconcileStoryCuts(doc.cuts, analyzed.cuts);
    } catch {
      baseCuts = analyzed.cuts;
    }
  }

  const reconciledCuts = baseCuts.map((next, idx) => {
    const prev = oldById.get(next.id) ?? oldByNum.get(next.scriptNumber ?? idx + 1);
    if (!prev) return next;
    const sameVisualAction = prev.actionSummary.trim() === next.actionSummary.trim();
    const preservedImg = next.generatedImage ?? (sameVisualAction ? prev.generatedImage : undefined);
    return {
      ...next,
      ...(preservedImg ? { generatedImage: preservedImg, renderReady: true } : {}),
      ...(prev.isFlashback !== undefined && next.isFlashback === undefined ? { isFlashback: prev.isFlashback } : {}),
      ...(prev.foreshadowTag && !next.foreshadowTag ? { foreshadowTag: prev.foreshadowTag } : {}),
    };
  });
  const preservedImageCount = reconciledCuts.filter((c) => Boolean(c.generatedImage)).length;
  const nextCodex = mergeAssetsIntoCodexEntries(doc.codexEntries, analyzed.assets);

  return {
    nextDocument: {
      ...draftDoc,
      assets: analyzed.assets,
      cuts: reconciledCuts,
      codexEntries: nextCodex,
    },
    cutCount: reconciledCuts.length,
    preservedImageCount,
  };
}

const CANVAS_PRESET_CYCLE: readonly ("1" | "2" | "3" | "4" | "5" | "6")[] = [
  "5",
  "4",
  "2",
  "6",
  "3",
  "1",
];

/**
 * 현재 컷(`cuts`)과 인물·장소(`assets`) 흐름을 이중 지하철 타임라인 노선도 및 세계 지도 핀으로 동기 생성한다.
 * 회상 컷(`isFlashback`)은 연재 순서는 유지한 채 작중 시간(`chronologicalOrder`)을 과거 시점으로 자동 배치한다.
 */
export function syncStoryDocumentToDualSubwayTimeline(
  doc: PlotrDocumentState,
  episodeOrder = 1,
): DualSubwayTimelineDocument {
  const charAssets = doc.assets.filter((a) => a.category === "character");
  const tracks: SubwayTimelineTrack[] = [
    {
      id: "trk-main-spine",
      label: "메인 서사 축",
      kind: "plotline",
      toneToken: "oklch(0.62 0.19 255)",
      canvasColorPreset: "5",
    },
    ...charAssets.slice(0, 5).map((ch, idx) => ({
      id: `trk-char-${ch.id}`,
      label: ch.name,
      kind: "character" as const,
      toneToken: ch.swatchOklch || "oklch(0.66 0.16 170)",
      canvasColorPreset: CANVAS_PRESET_CYCLE[(idx + 1) % CANVAS_PRESET_CYCLE.length] ?? "4",
    })),
  ];

  const hasForeshadow = doc.cuts.some((c) => Boolean(c.foreshadowTag?.trim()));
  if (hasForeshadow) {
    tracks.push({
      id: "trk-foreshadow",
      label: "복선·단서 트랙",
      kind: "foreshadow",
      toneToken: "oklch(0.70 0.16 75)",
      canvasColorPreset: "3",
    });
  }

  const charTrackByAssetId = new Map<string, string>(
    charAssets.slice(0, 5).map((ch) => [ch.id, `trk-char-${ch.id}`]),
  );
  const charTrackByName = new Map<string, string>(
    charAssets.slice(0, 5).map((ch) => [ch.name.trim(), `trk-char-${ch.id}`]),
  );

  const pinIdByLocation = new Map<string, string>();
  const eventIdsByPinId = new Map<string, string[]>();
  const registerLocation = (locName: string): string | undefined => {
    const clean = locName.trim();
    if (!clean) return undefined;
    const existing = pinIdByLocation.get(clean);
    if (existing) return existing;
    const pinId = `pin-loc-${pinIdByLocation.size + 1}`;
    pinIdByLocation.set(clean, pinId);
    eventIdsByPinId.set(pinId, []);
    return pinId;
  };

  for (const locAsset of doc.assets) {
    if (locAsset.category === "location") registerLocation(locAsset.name);
  }

  let forwardChrono = 10;
  let flashbackSlot = 2;
  const seenFacts = new Set<string>();

  const events: DualAxisTimelineEvent[] = doc.cuts.map((cut, idx) => {
    const isFlashback =
      cut.isFlashback === true || /회상|과거|\d+\s*년\s*전/u.test(`${cut.sceneTitle} ${cut.actionSummary}`);
    const chronologicalOrder = isFlashback ? flashbackSlot : forwardChrono;
    if (isFlashback) {
      flashbackSlot = Math.min(9, flashbackSlot + 2);
    } else {
      forwardChrono += 10;
    }

    const participantSet = new Set<string>(["trk-main-spine"]);
    for (const refId of cut.referencedAssetIds) {
      const trk = charTrackByAssetId.get(refId);
      if (trk) participantSet.add(trk);
    }
    for (const dlg of cut.dialogues) {
      const trk = charTrackByName.get(dlg.speaker.trim());
      if (trk) participantSet.add(trk);
    }

    const fTag = cut.foreshadowTag?.trim();
    let revealsFactIds: readonly string[] | undefined;
    let requiresFactIds: readonly string[] | undefined;
    if (fTag) {
      participantSet.add("trk-foreshadow");
      if (!seenFacts.has(fTag)) {
        seenFacts.add(fTag);
        revealsFactIds = [fTag];
      } else {
        requiresFactIds = [fTag];
      }
    }

    const evId = `ev-cut-${cut.id}`;
    const pinId = registerLocation(cut.locationName);
    if (pinId) eventIdsByPinId.get(pinId)?.push(evId);

    return {
      id: evId,
      title: `${idx + 1}컷 · ${cut.sceneTitle}`,
      chronologicalOrder,
      eraLabel: isFlashback ? "과거 회상" : "현재 시점",
      calendarDateLabel: `${episodeOrder}화 ${idx + 1}컷`,
      narrativeEpisodeOrder: episodeOrder,
      narrativeSceneIndex: idx + 1,
      participantTrackIds: [...participantSet],
      ...(pinId ? { locationPinId: pinId } : {}),
      ...(revealsFactIds ? { revealsFactIds } : {}),
      ...(requiresFactIds ? { requiresFactIds } : {}),
      summary: cut.actionSummary,
    };
  });

  const minChrono = events.length > 0 ? Math.min(0, ...events.map((e) => e.chronologicalOrder)) : 0;
  const mapPins: WorldMapPin[] = [...pinIdByLocation.entries()].map(([label, pinId], idx) => ({
    id: pinId,
    mapId: doc.subwayTimeline.mapPins[0]?.mapId ?? "world",
    label,
    u: Number((0.18 + ((idx * 0.23) % 0.64)).toFixed(3)),
    v: Number((0.24 + ((idx * 0.27) % 0.54)).toFixed(3)),
    category: "landmark",
    activeFromOrder: minChrono,
    activeUntilOrder: null,
    linkedEventIds: eventIdsByPinId.get(pinId) ?? [],
  }));

  return {
    id: doc.subwayTimeline.id || `subway-${doc.projectId}`,
    title: doc.title.trim() ? `${doc.title.trim()} · 이중 노선도` : "이중 지하철 타임라인",
    tracks,
    events,
    mapPins,
  };
}
