import type { PlotrCutCard, PlotrCutDialogue, StoryCutImage } from "./story-beat-types";
import { retimeStoryCuts } from "./story-beat-script-cut-engine";
import { parseStoryScriptCutBody, scanStoryScript, summarizeStoryScriptCut } from "./story-script-parser";

function groupBy<T, K>(items: readonly T[], key: (item: T) => K | undefined): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const value = key(item);
    if (value === undefined) continue;
    const group = groups.get(value) ?? [];
    group.push(item);
    groups.set(value, group);
  }
  return groups;
}

function storedSource(cut: PlotrCutCard): { source?: string; number?: number } {
  const legacyObject = typeof cut.scriptSource === "object" ? cut.scriptSource : undefined;
  const raw = typeof cut.scriptSource === "string" ? cut.scriptSource : legacyObject?.raw;
  const objectNumber = legacyObject?.markerNumber;
  const number = cut.scriptNumber ?? objectNumber;
  const conflictingNumbers = cut.scriptNumber !== undefined && objectNumber !== undefined && cut.scriptNumber !== objectNumber;
  if (raw === undefined) return { number: conflictingNumbers ? undefined : number };
  const normalized = raw.replace(/\r\n?/gu, "\n").trim();
  const legacy = scanStoryScript(normalized);
  // 예전 문서에 표기까지 저장된 경우에만 실제 경계에서 번호를 읽는다.
  const bucket = legacy?.length === 1 ? legacy[0] : undefined;
  return { source: bucket ? bucket.source.trim() : normalized, number: conflictingNumbers ? undefined : number ?? bucket?.number };
}

function dialogueContent(dialogues: readonly PlotrCutDialogue[]) {
  return dialogues.map(({ speaker, text, kind }) => [speaker, text, kind]);
}

function contentKey(cut: PlotrCutCard): string {
  const source = typeof cut.scriptSource === "object" ? cut.scriptSource : cut;
  return JSON.stringify([source.actionSummary, dialogueContent(source.dialogues)]);
}

function changedSourceCut(previous: PlotrCutCard, parsed: PlotrCutCard, previousSource: string | undefined): PlotrCutCard {
  const images = [...(previous.sourceImages ?? []), ...(previous.generatedImage ? [previous.generatedImage] : [])];
  const bySource = new Map<string, StoryCutImage>();
  for (const image of images) bySource.set(JSON.stringify(image), image);
  const sourceImages = [...bySource.values()];
  if (sourceImages.length > 200) throw new Error("보존할 생성 원본이 200개를 넘어요. 기존 컷을 보관한 뒤 다시 분해해 주세요.");

  const previousBucket = previousSource === undefined ? undefined : parseStoryScriptCutBody(previousSource);
  const storedAnalysis = typeof previous.scriptSource === "object" ? previous.scriptSource : undefined;
  const sourceDialogues = storedAnalysis?.dialogues ?? previousBucket?.dialogues;
  const sourceAction = storedAnalysis?.actionSummary
    ?? (previousBucket && summarizeStoryScriptCut(previousBucket, previous.orderIndex));
  const actionSummary = previous.actionSummary === sourceAction ? parsed.actionSummary : previous.actionSummary;
  const dialogues = sourceDialogues && JSON.stringify(dialogueContent(previous.dialogues)) === JSON.stringify(dialogueContent(sourceDialogues))
    ? parsed.dialogues
    : previous.dialogues;
  const camera = previous.parsedCamera;
  const hasStagedCamera = previous.framingPreset !== undefined || previous.blocking3d !== undefined;
  const cameraShot = camera && !hasStagedCamera && previous.cameraShot === camera.cameraShot ? parsed.cameraShot : previous.cameraShot;
  const cameraSide = camera && !hasStagedCamera && previous.cameraSide === camera.cameraSide ? parsed.cameraSide : previous.cameraSide;
  const cameraMoveCue = camera && !hasStagedCamera && previous.cameraMoveCue === camera.cameraMoveCue ? parsed.cameraMoveCue : previous.cameraMoveCue;
  const parsedBrief = `${parsed.cameraShot} · ${parsed.actionSummary}`;
  const compositionBrief = cameraShot !== parsed.cameraShot && parsed.compositionBrief.endsWith(parsedBrief)
    ? `${parsed.compositionBrief.slice(0, -parsedBrief.length)}${cameraShot} · ${parsed.actionSummary}`
    : parsed.compositionBrief;

  return {
    ...parsed,
    id: previous.id,
    productionSceneId: previous.productionSceneId,
    actionSummary,
    dialogues,
    cameraShot,
    cameraSide,
    cameraMoveCue,
    framingPreset: previous.framingPreset ?? parsed.framingPreset,
    blocking3d: previous.blocking3d ?? parsed.blocking3d,
    contiSketchDataUrl: previous.contiSketchDataUrl ?? parsed.contiSketchDataUrl,
    compositionBrief,
    generatedImage: undefined,
    renderReady: false,
    ...(sourceImages.length ? { sourceImages } : {}),
  };
}

function hasMergedFollowingCut(old: PlotrCutCard, parsed: readonly PlotrCutCard[], index: number): boolean {
  let combined = parsed[index]?.actionSummary ?? "";
  if (!combined || combined === old.actionSummary) return false;
  for (const following of parsed.slice(index + 1)) {
    combined = (combined + " " + following.actionSummary).trim();
    if (combined === old.actionSummary) return true;
    if (!old.actionSummary.startsWith(combined)) return false;
  }
  return false;
}

/** 원문 동일성이나 명시 번호가 확실한 컷만 잇고, 모호한 재분해는 기존 문서 전체를 지킨다. */
export function reconcileStoryCuts(previous: readonly PlotrCutCard[], parsed: readonly PlotrCutCard[]): readonly PlotrCutCard[] {
  if (new Set(previous.map((cut) => cut.id)).size !== previous.length) {
    throw new Error("기존 컷 식별자가 겹쳐요. 원본을 보존하고 중복 컷을 먼저 확인해 주세요.");
  }
  if (new Set(parsed).size !== parsed.length) throw new Error("같은 컷이 중복 입력되어 재분해를 중단했어요.");
  const sources = new Map([...previous, ...parsed].map((cut) => [cut, storedSource(cut)]));
  const sourceKey = (cut: PlotrCutCard) => sources.get(cut)?.source;
  const numberKey = (cut: PlotrCutCard) => sources.get(cut)?.number;
  const previousBySource = groupBy(previous, sourceKey);
  const parsedBySource = groupBy(parsed, sourceKey);
  const previousByNumber = groupBy(previous, numberKey);
  const parsedByNumber = groupBy(parsed, numberKey);
  const matches = new Map<PlotrCutCard, PlotrCutCard>();
  const matched = new Set<PlotrCutCard>();

  for (const next of parsed) {
    const key = sourceKey(next);
    const candidates = key === undefined ? [] : previousBySource.get(key) ?? [];
    const old = candidates[0];
    if (key !== undefined && old && candidates.length === 1 && parsedBySource.get(key)?.length === 1) {
      matches.set(next, old);
      matched.add(old);
    }
  }
  for (const next of parsed) {
    if (matches.has(next)) continue;
    const number = numberKey(next);
    if (number === undefined) continue;
    const candidates = previousByNumber.get(number) ?? [];
    const old = candidates[0];
    if (old && !matched.has(old) && candidates.length === 1 && parsedByNumber.get(number)?.length === 1) {
      matches.set(next, old);
      matched.add(old);
    }
  }
  const legacyByContent = groupBy(previous.filter((cut) => sourceKey(cut) === undefined && !matched.has(cut)), contentKey);
  const unmatchedByContent = groupBy(parsed.filter((cut) => !matches.has(cut)), contentKey);
  for (const next of parsed) {
    if (matches.has(next)) continue;
    const key = contentKey(next);
    const candidates = legacyByContent.get(key) ?? [];
    const old = candidates[0];
    const oldNumber = old && numberKey(old);
    const nextNumber = numberKey(next);
    if (old && candidates.length === 1 && unmatchedByContent.get(key)?.length === 1
      && (oldNumber === undefined || nextNumber === undefined || oldNumber === nextNumber)) {
      matches.set(next, old);
      matched.add(old);
    }
  }
  if (matched.size !== previous.length) {
    throw new Error("삭제·분할·변경된 컷을 원문과 안전하게 연결할 수 없어요. 기존 컷과 생성 원본을 보존했으니 컷 번호와 중복 원문을 확인해 주세요.");
  }
  for (const [index, next] of parsed.entries()) {
    const old = matches.get(next);
    if (old && sourceKey(old) === sourceKey(next) && hasMergedFollowingCut(old, parsed, index)) {
      throw new Error("직접 병합한 컷을 다시 나누면 내용이 겹칠 수 있어요. 기존 컷을 보존했으니 병합된 원고를 먼저 확인해 주세요.");
    }
  }

  const usedIds = new Set(previous.map((cut) => cut.id));
  const nextIds = new Map<PlotrCutCard, string>();
  for (const next of parsed) {
    const old = matches.get(next);
    let id = old?.id ?? next.id;
    if (!old) {
      let suffix = 1;
      while (usedIds.has(id)) id = next.id.slice(0, 230) + "-parsed-" + suffix++;
    }
    usedIds.add(id);
    nextIds.set(next, id);
  }
  const proposedIds = groupBy(parsed, (cut) => cut.id);
  const remapReferences = (ids: readonly string[] | undefined): readonly string[] | undefined => ids?.map((id) => {
    const candidates = proposedIds.get(id) ?? [];
    if (candidates.length > 1) throw new Error("새 컷의 참조 식별자가 겹쳐요. 기존 컷을 보존하고 중복 번호를 먼저 확인해 주세요.");
    const candidate = candidates[0];
    return candidate ? nextIds.get(candidate) ?? id : id;
  });

  return retimeStoryCuts(parsed.map((next) => {
    const old = matches.get(next);
    const sameSource = old && (sourceKey(old) !== undefined
      ? sourceKey(old) === sourceKey(next)
      : contentKey(old) === contentKey(next));
    if (old && sameSource) {
      return {
        ...next, ...old,
        scenePrompt: old.scenePrompt ?? next.scenePrompt,
        originalScenePrompt: old.originalScenePrompt ?? next.originalScenePrompt,
        sceneEnvironment: old.sceneEnvironment ?? next.sceneEnvironment,
        panelType: old.panelType ?? next.panelType,
        isFlashback: old.isFlashback ?? next.isFlashback,
        contiSketchDataUrl: old.contiSketchDataUrl ?? next.contiSketchDataUrl,
        scriptSource: next.scriptSource,
        scriptNumber: next.scriptNumber,
        parsedCamera: old.parsedCamera,
        orderIndex: next.orderIndex,
        renderReady: Boolean(old.generatedImage),
      };
    }
    const cut = old ? changedSourceCut(old, next, sourceKey(old)) : next;
    return { ...cut, id: nextIds.get(next) ?? cut.id, referenceCutIds: remapReferences(cut.referenceCutIds) };
  }), false);
}
