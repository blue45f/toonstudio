/**
 * Plotr 대본/소설 원고 → 컷 분해 엔진 (Script Insight), 180° 리버스 샷 축 점검,
 * 말풍선 원본 대사 동기화, 컷 분할·병합·순서 변경 순수 연산 모듈.
 */
import type {
  PlotrCameraSide,
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrCutDialogue,
  PlotrEffectLineKind,
  PlotrInputMode,
  PlotrOutputFormat,
  PlotrReverseShotWarning,
} from "./story-beat-types";

import { parseStoryScriptBuckets, summarizeStoryScriptCut } from "./story-script-parser";
import { crossesStoryCameraAxis, reflectStoryCameraAxis } from "./story-camera-axis";

export interface ParseScriptToCutsInput {
  readonly script: string;
  readonly format: PlotrOutputFormat;
  readonly inputMode: PlotrInputMode;
  readonly worldSettingNote?: string;
  readonly assets?: readonly PlotrConsistencyAsset[];
  readonly panelBorderEnabled?: boolean;
  readonly panelBorderWidthPx?: number;
}

function inferCameraAndEmotion(
  action: string,
  dialogues: readonly PlotrCutDialogue[],
  cutIndex: number,
  totalCuts: number,
  format: PlotrOutputFormat,
): {
  readonly cameraShot: string;
  readonly cameraSide: PlotrCameraSide;
  readonly emotionBeat: string;
  readonly tensionScore: number;
  readonly effectLine: PlotrEffectLineKind;
  readonly sfxText: string;
  readonly durationSec?: number;
  readonly cameraMoveCue?: string;
  readonly subtitleTimingLabel?: string;
} {
  const combined = `${action} ${dialogues.map((d) => d.text).join(" ")}`;
  let cameraShot = "미디엄샷 · 아이레벨";
  let emotionBeat = "전개 집중";
  let effectLine: PlotrEffectLineKind = "none";
  let sfxText = "";
  let baseTension = Math.round(40 + ((cutIndex + 1) / Math.max(1, totalCuts)) * 48);

  if (/눈동자|클로즈업|시선|표정|손바닥|손목|LED|경고등/u.test(combined)) {
    cameraShot = "익스트림 클로즈업 85mm";
    emotionBeat = "긴장 · 포착";
    effectLine = "focus";
    baseTension += 8;
  } else if (/돌진|단검|균열|열리며|소리|깜빡|잡힌다|뒤집/u.test(combined)) {
    cameraShot = "로우앵글 다이내믹 28mm";
    emotionBeat = "충격 · 반전";
    effectLine = "speed";
    sfxText = /균열|문|쾅/u.test(combined) ? "쾅!" : "번쩍!";
    baseTension += 12;
  } else if (/하늘|전경|연회장|승강장|현관|창밖/u.test(combined)) {
    cameraShot = "와이드 풀샷 · 공간 설정";
    emotionBeat = "분위기 도입";
  } else if (/웃으며|두근|햇살|새빨개/u.test(combined)) {
    cameraShot = "바스트 투샷 50mm";
    emotionBeat = "설렘 · 여운";
    sfxText = "두근…";
  }

  if (cutIndex === totalCuts - 1) {
    baseTension = Math.min(98, Math.max(baseTension, 84));
    if (effectLine === "none") effectLine = "focus";
  }

  let cameraMoveCue: string | undefined;
  let subtitleTimingLabel: string | undefined;

  if (format === "cuttoon") {
    cameraShot = cameraShot.replace("와이드 풀샷", "정방형 풀샷");
  } else if (format === "print-manga") {
    cameraShot = `${Math.floor(cutIndex / 4) + 1}쪽 ${(cutIndex % 4) + 1}칸 · ${cameraShot}`;
  } else if (format === "promo-shorts") {
    const beatTag =
      cutIndex === 0
        ? "훅(0~2.5초)"
        : cutIndex === totalCuts - 1
          ? "CTA 엔딩"
          : cutIndex === Math.max(1, totalCuts - 2)
            ? "클라이맥스"
            : "전개 가속";
    cameraShot = `9:16 세로 · ${beatTag} · ${cameraShot}`;
    emotionBeat = beatTag;
    cameraMoveCue =
      cutIndex === 0
        ? "빠른 줌인 · 훅 시선 고정"
        : cutIndex === totalCuts - 1
          ? "슬로우 홀드 · CTA 배너 인"
          : "다이내믹 푸시인";
  } else if (format === "ai-drama") {
    cameraShot = `2.39:1 시네마 · ${cameraShot}`;
    cameraMoveCue =
      dialogues.length > 0
        ? cutIndex % 2 === 0
          ? "돌리 인 · 대사 감정 클로즈업"
          : "오버더숄더 리버스 팬"
        : "크레인 슬로우 트래킹";
  }

  const cameraSide: PlotrCameraSide =
    dialogues.length > 0 && cutIndex % 2 === 1
      ? "right"
      : dialogues.length > 0 && cutIndex % 2 === 0
        ? "left"
        : "center";

  const durationSec =
    format === "video-storyboard"
      ? cutIndex === totalCuts - 1
        ? 5
        : dialogues.length > 0
          ? 4
          : 3
      : format === "promo-shorts"
        ? cutIndex === 0
          ? 2.2
          : cutIndex === totalCuts - 1
            ? 3.2
            : dialogues.length > 0
              ? 2.8
              : 2.4
        : format === "ai-drama"
          ? dialogues.length > 0
            ? 4.8
            : 3.6
          : undefined;

  if (format === "ai-drama" && durationSec !== undefined) {
    const startSec = Number((cutIndex * 4.2).toFixed(1));
    const endSec = Number((startSec + durationSec).toFixed(1));
    subtitleTimingLabel = `${startSec.toFixed(1)}s–${endSec.toFixed(1)}s`;
  } else if (format === "promo-shorts" && durationSec !== undefined) {
    const startSec = Number((cutIndex * 2.5).toFixed(1));
    const endSec = Number((startSec + durationSec).toFixed(1));
    subtitleTimingLabel = `${startSec.toFixed(1)}s–${endSec.toFixed(1)}s`;
  }

  return {
    cameraShot,
    cameraSide,
    emotionBeat,
    tensionScore: Math.max(20, Math.min(99, baseTension)),
    effectLine,
    sfxText,
    durationSec,
    cameraMoveCue,
    subtitleTimingLabel,
  };
}

function matchReferencedAssets(
  text: string,
  assets: readonly PlotrConsistencyAsset[],
): { readonly ids: readonly string[]; readonly locationName: string } {
  const ids: string[] = [];
  let locationName = "";
  for (const asset of assets) {
    if (!asset.name.trim()) continue;
    if (text.includes(asset.name.trim())) {
      ids.push(asset.id);
      if (asset.category === "location" && !locationName) {
        locationName = asset.name.trim();
      }
    }
  }
  return { ids: Object.freeze(ids), locationName };
}

function splitProseIntoChunks(script: string, format: PlotrOutputFormat): string[] {
  const paragraphs = script
    .split(/\n{2,}/u)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length >= 2) return paragraphs;

  const sentences = script
    .split(/(?<=[.?!…])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const groupSize = format === "cuttoon" ? 1 : 2;
  const chunks: string[] = [];
  for (let i = 0; i < sentences.length; i += groupSize) {
    chunks.push(sentences.slice(i, i + groupSize).join("\n"));
  }
  return chunks.length > 0 ? chunks : [script.trim()];
}

/**
 * 대본([컷 N] 마커) 또는 웹소설 산문(스토리 모드)을 형식별 컷 카드 목록으로 분해한다.
 */
export function parseScriptToPlotrCuts(
  input: ParseScriptToCutsInput,
): readonly PlotrCutCard[] {
  const trimmed = input.script.trim();
  if (!trimmed) return Object.freeze([]);

  const assets = input.assets ?? [];
  const buckets = parseStoryScriptBuckets(trimmed, () => splitProseIntoChunks(trimmed, input.format));
  const usedIds = new Set<string>();
  let lastLocation =
    assets.find((a) => a.category === "location")?.name ??
    (input.worldSettingNote?.trim().slice(0, 18) || "주요 무대");

  const cuts: PlotrCutCard[] = buckets.map((bucket, idx) => {
    const actionSummary = summarizeStoryScriptCut(bucket, idx);
    const combinedText = `${actionSummary} ${bucket.dialogues.map((d) => `${d.speaker} ${d.text}`).join(" ")}`;
    const matched = matchReferencedAssets(combinedText, assets);
    if (matched.locationName) lastLocation = matched.locationName;

    const meta = inferCameraAndEmotion(
      actionSummary,
      bucket.dialogues,
      idx,
      buckets.length,
      input.format,
    );
    const contextPrefix = input.worldSettingNote?.trim()
      ? `[세계관 반영] ${input.worldSettingNote.trim().slice(0, 36)} · `
      : "";
    const parsedCamera = {
      cameraShot: meta.cameraShot,
      cameraSide: meta.cameraSide,
      ...(meta.cameraMoveCue ? { cameraMoveCue: meta.cameraMoveCue } : {}),
    };

    const baseId = `plotr-cut-${bucket.number ?? idx + 1}`;
    let cutId = baseId;
    let suffix = idx + 1;
    while (usedIds.has(cutId)) cutId = `${baseId}-${suffix++}`;
    usedIds.add(cutId);
    return Object.freeze({
      id: cutId,
      scriptSource: bucket.source,
      ...(bucket.number !== undefined ? { scriptNumber: bucket.number } : {}),
      orderIndex: idx,
      sceneTitle: `${bucket.number ?? idx + 1}컷`,
      actionSummary,
      dialogues: Object.freeze(bucket.dialogues),
      ...parsedCamera,
      parsedCamera,
      locationName: matched.locationName || lastLocation,
      emotionBeat: meta.emotionBeat,
      tensionScore: meta.tensionScore,
      effectLine: meta.effectLine,
      sfxText: meta.sfxText,
      referencedAssetIds: matched.ids,
      bubblesApplied: false,
      panelBorderEnabled: input.panelBorderEnabled ?? true,
      panelBorderWidthPx: input.panelBorderWidthPx ?? 3,
      renderReady: false,
      compositionBrief: `${contextPrefix}${meta.cameraShot} · ${actionSummary}`,
      ...(meta.durationSec !== undefined ? { durationSec: meta.durationSec } : {}),
      ...(meta.subtitleTimingLabel ? { subtitleTimingLabel: meta.subtitleTimingLabel } : {}),
      ...(idx === buckets.length - 1 ? { foreshadowTag: "다음 화 클리프행어" } : {}),
    });
  });

  return retimeStoryCuts(cuts, false);
}

/**
 * 플로터 영화/영상 콘티 180° 규칙(리버스 샷 축 유지) 점검기.
 * 같은 장소에서 서로 다른 화자가 이어질 때 카메라 측이 같은 방향에 겹치면 경고를 낸다.
 */
export function auditReverseShotAxis(
  cuts: readonly PlotrCutCard[],
): readonly PlotrReverseShotWarning[] {
  const warnings: PlotrReverseShotWarning[] = [];
  for (let i = 1; i < cuts.length; i += 1) {
    const prev = cuts[i - 1]!;
    const curr = cuts[i]!;
    const prevSpeaker = prev.dialogues[0]?.speaker.trim() ?? "";
    const currSpeaker = curr.dialogues[0]?.speaker.trim() ?? "";
    const sameScene = prev.locationName === curr.locationName;
    const crossing = sameScene && prev.blocking3d && curr.blocking3d && crossesStoryCameraAxis(prev.blocking3d, curr.blocking3d);
    const gaze = sameScene && !prev.blocking3d && !curr.blocking3d && prevSpeaker && currSpeaker && prevSpeaker !== currSpeaker && prev.cameraSide !== "center" && prev.cameraSide === curr.cameraSide;
    if (crossing || gaze) warnings.push({
      cutId: curr.id, previousCutId: prev.id, locationName: curr.locationName,
      messageKo: crossing ? `${prev.sceneTitle} → ${curr.sceneTitle}: 카메라가 같은 배우 축의 반대편으로 넘어갔어요.` : `${prev.sceneTitle} → ${curr.sceneTitle}: 서로 다른 화자의 시선 방향이 같아요. 3D 정보가 없어 시선만 점검했어요.`,
    });
  }
  return Object.freeze(warnings);
}

export function fixReverseShotAxisOnCut(
  cuts: readonly PlotrCutCard[],
  cutId: string,
): readonly PlotrCutCard[] {
  const startIdx = cuts.findIndex((c) => c.id === cutId);
  if (startIdx < 0) return cuts;
  return cuts.map((cut, index) => index === startIdx ? {
    ...cut,
    ...(cut.blocking3d ? { blocking3d: reflectStoryCameraAxis(cut.blocking3d) } : {}),
    cameraSide: cut.cameraSide === "left" ? "right" as const : "left" as const,
  } : cut);
}

/**
 * 컷 위 말풍선 대사를 수정하면 원본 대사 배열에도 즉시 반영해,
 * '말풍선 삭제' 후 '말풍선 다시 올리기'를 해도 수정 대사가 보존되게 한다.
 */
export function updateCutDialoguePreservingSource(
  cuts: readonly PlotrCutCard[],
  cutId: string,
  dialogueId: string,
  nextText: string,
): readonly PlotrCutCard[] {
  return Object.freeze(
    cuts.map((cut) => {
      if (cut.id !== cutId) return cut;
      return Object.freeze({
        ...cut,
        dialogues: Object.freeze(
          cut.dialogues.map((dlg) =>
            dlg.id === dialogueId ? Object.freeze({ ...dlg, text: nextText }) : dlg,
          ),
        ),
      });
    }),
  );
}

export function batchToggleCutBubbles(
  cuts: readonly PlotrCutCard[],
  apply: boolean,
): readonly PlotrCutCard[] {
  return Object.freeze(
    cuts.map((cut) => {
      if (!apply) {
        return Object.freeze({ ...cut, bubblesApplied: false });
      }
      // 대사가 있고 콘티 조립이 끝났거나 편집 중인 컷에 말풍선 활성화
      return Object.freeze({
        ...cut,
        bubblesApplied: cut.dialogues.length > 0,
      });
    }),
  );
}

export function applyGlobalPanelBorder(
  cuts: readonly PlotrCutCard[],
  enabled: boolean,
  widthPx: number,
): readonly PlotrCutCard[] {
  const safeWidth = Math.max(1, Math.min(12, Math.round(widthPx)));
  return Object.freeze(
    cuts.map((cut) =>
      Object.freeze({
        ...cut,
        panelBorderEnabled: enabled,
        panelBorderWidthPx: safeWidth,
      }),
    ),
  );
}

export function toggleCutAssetReference(
  cuts: readonly PlotrCutCard[],
  cutId: string,
  assetId: string,
): readonly PlotrCutCard[] {
  return Object.freeze(
    cuts.map((cut) => {
      if (cut.id !== cutId) return cut;
      const exists = cut.referencedAssetIds.includes(assetId);
      const nextRefs = exists
        ? cut.referencedAssetIds.filter((id) => id !== assetId)
        : [...cut.referencedAssetIds, assetId];
      return Object.freeze({
        ...cut,
        referencedAssetIds: Object.freeze(nextRefs),
      });
    }),
  );
}

export function retimeStoryCuts(cuts: readonly PlotrCutCard[], renumber = true): readonly PlotrCutCard[] {
  let cursor = 0;
  return cuts.map((cut, orderIndex) => {
    const duration = cut.durationSec;
    const subtitleTimingLabel = duration === undefined ? undefined : `${cursor.toFixed(1)}s–${(cursor + duration).toFixed(1)}s`;
    cursor += duration ?? 0;
    return { ...cut, orderIndex, sceneTitle: renumber ? `${orderIndex + 1}컷` : cut.sceneTitle, subtitleTimingLabel };
  });
}

export function movePlotrCut(
  cuts: readonly PlotrCutCard[],
  cutId: string,
  direction: -1 | 1,
): readonly PlotrCutCard[] {
  const idx = cuts.findIndex((c) => c.id === cutId);
  const targetIdx = idx + direction;
  if (idx < 0 || targetIdx < 0 || targetIdx >= cuts.length) return cuts;
  const copy = [...cuts];
  const moved = copy[idx];
  if (!moved) return cuts;
  copy.splice(idx, 1);
  copy.splice(targetIdx, 0, moved);
  return retimeStoryCuts(copy);
}

export function splitPlotrCut(
  cuts: readonly PlotrCutCard[],
  cutId: string,
): readonly PlotrCutCard[] {
  const idx = cuts.findIndex((c) => c.id === cutId);
  if (idx < 0) return cuts;
  const target = cuts[idx]!;
  // An unrelated merge can shrink the list without freeing a prior split's ID.
  const reservedIds = new Set(cuts.flatMap((cut) => [cut.id, ...(cut.referenceCutIds ?? [])]));
  let suffix = cuts.length + 1;
  while (reservedIds.has(`${target.id}-split-${suffix}`)) suffix += 1;
  const halfDlg = Math.ceil(target.dialogues.length / 2);
  const firstCut: PlotrCutCard = Object.freeze({
    ...target,
    scriptSource: undefined,
    scriptNumber: undefined,
    parsedCamera: undefined,
    dialogues: Object.freeze(target.dialogues.slice(0, halfDlg)),
    ...(target.durationSec ? { durationSec: target.durationSec / 2 } : {}),
  });
  const secondCut: PlotrCutCard = Object.freeze({
    ...target,
    scriptSource: undefined,
    scriptNumber: undefined,
    parsedCamera: undefined,
    id: `${target.id}-split-${suffix}`,
    actionSummary: `${target.actionSummary} (이어지는 리액션)`,
    dialogues: Object.freeze(target.dialogues.slice(halfDlg)),
    ...(target.durationSec ? { durationSec: target.durationSec / 2 } : {}),
    cameraSide: target.cameraSide === "left" ? "right" : "left",
    renderReady: false,
  });
  const combined = [...cuts.slice(0, idx), firstCut, secondCut, ...cuts.slice(idx + 1)];
  return retimeStoryCuts(combined);
}

/** 재분해로 번호가 겹친 말풍선도 합친 컷 안에서 하나씩 편집할 수 있게 한다. */
function mergeDialogues(lines: readonly PlotrCutDialogue[]): readonly PlotrCutDialogue[] {
  const reserved = new Set(lines.map(line => line.id));
  if (reserved.size === lines.length) return Object.freeze(lines);
  const seen = new Set<string>();
  let suffix = 0;
  return Object.freeze(lines.map(line => {
    if (!seen.has(line.id)) {
      seen.add(line.id);
      return line;
    }
    let id: string;
    do { id = `dlg-merged-${++suffix}`; } while (reserved.has(id));
    return Object.freeze({ ...line, id });
  }));
}

export function mergePlotrCutWithNext(
  cuts: readonly PlotrCutCard[],
  cutId: string,
): readonly PlotrCutCard[] {
  const idx = cuts.findIndex((c) => c.id === cutId);
  if (idx < 0 || idx >= cuts.length - 1) return cuts;
  const a = cuts[idx]!;
  const b = cuts[idx + 1]!;
  if (a.productionSceneId !== b.productionSceneId) return cuts;
  const mergedRefs = Array.from(new Set([...a.referencedAssetIds, ...b.referencedAssetIds]));
  const merged: PlotrCutCard = Object.freeze({
    ...a,
    scriptSource: undefined,
    scriptNumber: undefined,
    parsedCamera: undefined,
    actionSummary: `${a.actionSummary} ${b.actionSummary}`.trim(),
    dialogues: mergeDialogues([...a.dialogues, ...b.dialogues]),
    referencedAssetIds: Object.freeze(mergedRefs),
    tensionScore: Math.max(a.tensionScore, b.tensionScore),
    ...(a.durationSec || b.durationSec ? { durationSec: (a.durationSec ?? 0) + (b.durationSec ?? 0) } : {}),
    sourceImages: [...(a.sourceImages ?? []), ...(b.sourceImages ?? []), ...(b.generatedImage ? [b.generatedImage] : [])],
  });
  const combined = [...cuts.slice(0, idx), merged, ...cuts.slice(idx + 2)];
  return retimeStoryCuts(combined);
}
