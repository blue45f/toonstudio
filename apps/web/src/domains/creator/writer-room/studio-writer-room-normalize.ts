import {
  STUDIO_WRITER_ROOM_LIMITS,
  STUDIO_WRITER_ROOM_SFX_EMPHASIS,
  STUDIO_WRITER_ROOM_SFX_SCALES,
  STUDIO_WRITER_ROOM_STAGES,
  STUDIO_WRITER_ROOM_SUGGESTION_STATUSES,
  STUDIO_WRITER_ROOM_VERSION,
  StudioWriterRoomDecisionSchema,
  StudioWriterRoomDocumentSchema,
  StudioWriterRoomSuggestionSchema,
  type StudioWriterRoomBeat,
  type StudioWriterRoomCompletion,
  type StudioWriterRoomDecision,
  type StudioWriterRoomDialogue,
  type StudioWriterRoomDocument,
  type StudioWriterRoomPanel,
  type StudioWriterRoomPremise,
  type StudioWriterRoomScene,
  type StudioWriterRoomSfx,
  type StudioWriterRoomStage,
  type StudioWriterRoomStages,
  type StudioWriterRoomSuggestion,
  type StudioWriterRoomSuggestionStatus,
} from "@toonstudio/contracts/studio-writer-room";

import {
  BLOCKED_PATH_SEGMENTS,
  SFX_PRESET_IDS,
  coerceTargetValue,
  findTargetValue,
  isRecord,
  normalizeCharacterId,
  normalizeCharacterIds,
  normalizeOrder,
  normalizeProvenanceRef,
  normalizeReferenceId,
  normalizeReferenceIds,
  normalizeSafeId,
  normalizeText,
  normalizeTimestamp,
  parseTargetPath,
} from "./studio-writer-room-target-path";

const TEXT_ENCODER = new TextEncoder();
const ARRAY_INDEX_PATTERN = /^(?:0|[1-9][0-9]*)$/u;

export class StudioWriterRoomCapacityError extends Error {
  readonly name = "StudioWriterRoomCapacityError";
  readonly code = "STUDIO_WRITER_ROOM_BYTE_BUDGET_EXCEEDED" as const;

  constructor() {
    super("Writer Room 문서가 canonical UTF-8 2,000,000바이트 저장 예산을 초과했어요.");
  }
}

export class StudioWriterRoomAdmissionError extends Error {
  readonly name = "StudioWriterRoomAdmissionError";
  readonly code = "STUDIO_WRITER_ROOM_UNSAFE_INPUT" as const;

  constructor() {
    super("Writer Room 입력에 접근자, sparse 배열, 순환 참조 또는 지원하지 않는 객체가 있어 안전하게 읽지 않았어요.");
  }
}

const EMPTY_STAGES: StudioWriterRoomStages = {
  premise: { text: "", characterIds: [] },
  synopsis: { text: "", characterIds: [] },
  "episode-outline": { title: "", summary: "", characterIds: [] },
  beats: { items: [] },
  scenes: { items: [] },
  "panel-plan": { items: [] },
  "dialogue-sfx": { dialogue: [], sfx: [] },
};

const EMPTY_COMPLETION: StudioWriterRoomCompletion = {
  premise: false,
  synopsis: false,
  "episode-outline": false,
  beats: false,
  scenes: false,
  "panel-plan": false,
  "dialogue-sfx": false,
};

/**
 * Produces a getter-free JSON-data clone before tolerant migration reads a single caller-owned
 * property. Dense arrays, plain/null-prototype records and data properties are the only admitted
 * containers. The traversal budget is derived from the serialized byte authority rather than a
 * product item count.
 */
function cloneInspectableSource(root: unknown): unknown {
  const clones = new Map<object, unknown>();
  const ancestors = new Set<object>();
  let visitedContainers = 0;
  let visitedProperties = 0;

  const visit = (value: unknown): unknown => {
    if (
      value === null
      || value === undefined
      || typeof value === "string"
      || typeof value === "number"
      || typeof value === "boolean"
    ) {
      return value;
    }
    if (
      typeof value === "bigint"
      || typeof value === "function"
      || typeof value === "symbol"
    ) {
      throw new StudioWriterRoomAdmissionError();
    }

    const object = value as object;
    if (ancestors.has(object)) throw new StudioWriterRoomAdmissionError();
    const existing = clones.get(object);
    if (existing !== undefined) return existing;

    let array: boolean;
    let prototype: object | null;
    let ownKeys: readonly PropertyKey[];
    try {
      array = Array.isArray(object);
      prototype = Object.getPrototypeOf(object) as object | null;
      ownKeys = Reflect.ownKeys(object);
    } catch {
      throw new StudioWriterRoomAdmissionError();
    }

    visitedContainers += 1;
    visitedProperties += ownKeys.length;
    if (
      visitedContainers > STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes
      || visitedProperties > STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes
    ) {
      throw new StudioWriterRoomCapacityError();
    }

    if (array) {
      if (prototype !== Array.prototype) throw new StudioWriterRoomAdmissionError();
      let lengthDescriptor: PropertyDescriptor | undefined;
      try {
        lengthDescriptor = Object.getOwnPropertyDescriptor(object, "length");
      } catch {
        throw new StudioWriterRoomAdmissionError();
      }
      if (
        !lengthDescriptor
        || !("value" in lengthDescriptor)
        || !Number.isSafeInteger(lengthDescriptor.value)
        || lengthDescriptor.value < 0
      ) {
        throw new StudioWriterRoomAdmissionError();
      }
      const length = lengthDescriptor.value as number;
      const minimumJsonBytes = length === 0 ? 2 : length * 2 + 1;
      if (minimumJsonBytes > STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes) {
        throw new StudioWriterRoomCapacityError();
      }
      if (
        ownKeys.length !== length + 1
        || ownKeys.some((key) => {
          if (key === "length") return false;
          if (typeof key !== "string" || !ARRAY_INDEX_PATTERN.test(key)) return true;
          const index = Number(key);
          return !Number.isSafeInteger(index) || index < 0 || index >= length;
        })
      ) {
        throw new StudioWriterRoomAdmissionError();
      }

      const result: unknown[] = [];
      clones.set(object, result);
      ancestors.add(object);
      try {
        for (let index = 0; index < length; index += 1) {
          let descriptor: PropertyDescriptor | undefined;
          try {
            descriptor = Object.getOwnPropertyDescriptor(object, String(index));
          } catch {
            throw new StudioWriterRoomAdmissionError();
          }
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            throw new StudioWriterRoomAdmissionError();
          }
          result.push(visit(descriptor.value as unknown));
        }
      } finally {
        ancestors.delete(object);
      }
      return result;
    }

    if (prototype !== Object.prototype && prototype !== null) {
      throw new StudioWriterRoomAdmissionError();
    }
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    clones.set(object, result);
    ancestors.add(object);
    try {
      for (const key of ownKeys) {
        if (typeof key !== "string" || BLOCKED_PATH_SEGMENTS.has(key)) {
          throw new StudioWriterRoomAdmissionError();
        }
        let descriptor: PropertyDescriptor | undefined;
        try {
          descriptor = Object.getOwnPropertyDescriptor(object, key);
        } catch {
          throw new StudioWriterRoomAdmissionError();
        }
        if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
          throw new StudioWriterRoomAdmissionError();
        }
        Object.defineProperty(result, key, {
          configurable: true,
          enumerable: true,
          writable: true,
          value: visit(descriptor.value as unknown),
        });
      }
    } finally {
      ancestors.delete(object);
    }
    return result;
  };

  try {
    return visit(root);
  } catch (cause) {
    if (
      cause instanceof StudioWriterRoomAdmissionError
      || cause instanceof StudioWriterRoomCapacityError
    ) {
      throw cause;
    }
    throw new StudioWriterRoomAdmissionError();
  }
}

export function utf8Serialized(value: unknown): { serialized: string; bytes: number } {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new StudioWriterRoomAdmissionError();
  }
  const canonical = serialized ?? "null";
  return { serialized: canonical, bytes: TEXT_ENCODER.encode(canonical).byteLength };
}

export function inspectSourceWithinByteBudget(value: unknown): unknown {
  const inspected = cloneInspectableSource(value);
  const { bytes } = utf8Serialized(inspected);
  if (bytes > STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes) {
    throw new StudioWriterRoomCapacityError();
  }
  return inspected;
}

export function decodeSource(value: unknown): unknown | null {
  if (typeof value !== "string") return inspectSourceWithinByteBudget(value);
  if (TEXT_ENCODER.encode(value).byteLength > STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes) {
    throw new StudioWriterRoomCapacityError();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return null;
  }
  return inspectSourceWithinByteBudget(parsed);
}

function sortByOrderAndId<T extends { id: string; order: number }>(items: T[]): T[] {
  return items.sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
}

function normalizeItemArray<T>(
  value: unknown,
  normalizeItem: (candidate: unknown) => T | null,
  idOf: (item: T) => string,
  sort: (items: T[]) => T[],
): T[] {
  const candidates = Array.isArray(value) ? value : [];
  const ids = new Set<string>();
  const result: T[] = [];
  for (const candidate of candidates) {
    const item = normalizeItem(candidate);
    if (!item || ids.has(idOf(item))) continue;
    ids.add(idOf(item));
    result.push(item);
  }
  return sort(result);
}

function normalizeBeat(value: unknown): StudioWriterRoomBeat | null {
  if (!isRecord(value)) return null;
  const id = normalizeSafeId(value.id ?? value.beatId);
  if (!id) return null;
  return {
    id,
    order: normalizeOrder(value.order ?? value.index),
    title: normalizeText(value.title ?? value.name, STUDIO_WRITER_ROOM_LIMITS.maxShortTextLength),
    summary: normalizeText(
      value.summary ?? value.description ?? value.text,
      STUDIO_WRITER_ROOM_LIMITS.maxTextLength,
    ),
    characterIds: normalizeCharacterIds(value.characterIds ?? value.characters),
  };
}

function normalizeScene(value: unknown): StudioWriterRoomScene | null {
  if (!isRecord(value)) return null;
  const id = normalizeSafeId(value.id ?? value.sceneId);
  if (!id) return null;
  return {
    id,
    order: normalizeOrder(value.order ?? value.index),
    beatIds: normalizeReferenceIds(value.beatIds ?? value.beats),
    heading: normalizeText(value.heading ?? value.title, STUDIO_WRITER_ROOM_LIMITS.maxShortTextLength),
    summary: normalizeText(
      value.summary ?? value.description ?? value.action,
      STUDIO_WRITER_ROOM_LIMITS.maxTextLength,
    ),
    location: normalizeText(value.location, STUDIO_WRITER_ROOM_LIMITS.maxShortTextLength),
    time: normalizeText(value.time ?? value.timeOfDay, STUDIO_WRITER_ROOM_LIMITS.maxShortTextLength),
    characterIds: normalizeCharacterIds(value.characterIds ?? value.characters),
  };
}

function normalizePanel(value: unknown): StudioWriterRoomPanel | null {
  if (!isRecord(value)) return null;
  const id = normalizeSafeId(value.id ?? value.panelId);
  if (!id) return null;
  return {
    id,
    order: normalizeOrder(value.order ?? value.index),
    sceneId: normalizeReferenceId(value.sceneId),
    shot: normalizeText(value.shot ?? value.framing, STUDIO_WRITER_ROOM_LIMITS.maxShortTextLength),
    action: normalizeText(
      value.action ?? value.description,
      STUDIO_WRITER_ROOM_LIMITS.maxTextLength,
    ),
    characterIds: normalizeCharacterIds(value.characterIds ?? value.characters),
  };
}

function normalizeDialogue(value: unknown): StudioWriterRoomDialogue | null {
  if (!isRecord(value)) return null;
  const id = normalizeSafeId(value.id ?? value.dialogueId);
  if (!id) return null;
  return {
    id,
    order: normalizeOrder(value.order ?? value.index),
    panelId: normalizeReferenceId(value.panelId),
    characterId: normalizeCharacterId(value.characterId) ?? null,
    text: normalizeText(value.text ?? value.dialogue, STUDIO_WRITER_ROOM_LIMITS.maxDialogueLength),
  };
}

function normalizeSfx(value: unknown): StudioWriterRoomSfx | null {
  if (!isRecord(value)) return null;
  const id = normalizeSafeId(value.id ?? value.sfxId);
  if (!id) return null;
  const rawPresetId = normalizeText(value.presetId, STUDIO_WRITER_ROOM_LIMITS.maxIdLength);
  const presetId = SFX_PRESET_IDS.has(rawPresetId) ? rawPresetId : null;
  const customText = normalizeText(
    value.customText ?? value.text,
    STUDIO_WRITER_ROOM_LIMITS.maxSfxTextLength,
  );
  if (!presetId && !customText) return null;
  const style = isRecord(value.style) ? value.style : value;
  const emphasis = STUDIO_WRITER_ROOM_SFX_EMPHASIS.includes(
    style.emphasis as (typeof STUDIO_WRITER_ROOM_SFX_EMPHASIS)[number],
  )
    ? (style.emphasis as (typeof STUDIO_WRITER_ROOM_SFX_EMPHASIS)[number])
    : "normal";
  const scale = STUDIO_WRITER_ROOM_SFX_SCALES.includes(
    style.scale as (typeof STUDIO_WRITER_ROOM_SFX_SCALES)[number],
  )
    ? (style.scale as (typeof STUDIO_WRITER_ROOM_SFX_SCALES)[number])
    : "medium";
  return {
    id,
    order: normalizeOrder(value.order ?? value.index),
    panelId: normalizeReferenceId(value.panelId),
    presetId,
    customText,
    style: { emphasis, scale },
  };
}

function stageRecord(source: Record<string, unknown>, key: string, legacyKey?: string): unknown {
  if (Object.hasOwn(source, key)) return source[key];
  return legacyKey && Object.hasOwn(source, legacyKey) ? source[legacyKey] : undefined;
}

function textStage(value: unknown): StudioWriterRoomPremise {
  if (typeof value === "string") {
    return { text: normalizeText(value, STUDIO_WRITER_ROOM_LIMITS.maxTextLength), characterIds: [] };
  }
  if (!isRecord(value)) return { text: "", characterIds: [] };
  return {
    text: normalizeText(value.text ?? value.content, STUDIO_WRITER_ROOM_LIMITS.maxTextLength),
    characterIds: normalizeCharacterIds(value.characterIds ?? value.characters),
  };
}

export function normalizeStages(value: unknown): StudioWriterRoomStages {
  const root = isRecord(value) ? value : {};
  const stages = isRecord(root.stages) ? root.stages : root;
  const outlineValue = stageRecord(stages, "episode-outline", "episodeOutline");
  const outline = isRecord(outlineValue) ? outlineValue : {};
  const beatsValue = stageRecord(stages, "beats");
  const scenesValue = stageRecord(stages, "scenes");
  const panelValue = stageRecord(stages, "panel-plan", "panelPlan") ?? root.panels;
  const dialogueSfxValue = stageRecord(stages, "dialogue-sfx", "dialogueSfx");
  const beats = isRecord(beatsValue) ? beatsValue.items ?? beatsValue.beats : beatsValue;
  const scenes = isRecord(scenesValue) ? scenesValue.items ?? scenesValue.scenes : scenesValue;
  const panels = isRecord(panelValue) ? panelValue.items ?? panelValue.panels : panelValue;
  const dialogueSfx = isRecord(dialogueSfxValue) ? dialogueSfxValue : {};
  const dialogue = dialogueSfx.dialogue ?? dialogueSfx.dialogues ?? root.dialogue ?? root.dialogues;
  const sfx = dialogueSfx.sfx ?? root.sfx;

  return {
    premise: textStage(stageRecord(stages, "premise")),
    synopsis: textStage(stageRecord(stages, "synopsis")),
    "episode-outline": {
      title: normalizeText(outline.title ?? outline.episodeTitle, STUDIO_WRITER_ROOM_LIMITS.maxShortTextLength),
      summary: normalizeText(
        outline.summary ?? outline.text ?? outline.content,
        STUDIO_WRITER_ROOM_LIMITS.maxTextLength,
      ),
      characterIds: normalizeCharacterIds(outline.characterIds ?? outline.characters),
    },
    beats: {
      items: normalizeItemArray(
        beats,
        normalizeBeat,
        ({ id }) => id,
        sortByOrderAndId,
      ),
    },
    scenes: {
      items: normalizeItemArray(
        scenes,
        normalizeScene,
        ({ id }) => id,
        sortByOrderAndId,
      ),
    },
    "panel-plan": {
      items: normalizeItemArray(
        panels,
        normalizePanel,
        ({ id }) => id,
        sortByOrderAndId,
      ),
    },
    "dialogue-sfx": {
      dialogue: normalizeItemArray(
        dialogue,
        normalizeDialogue,
        ({ id }) => id,
        sortByOrderAndId,
      ),
      sfx: normalizeItemArray(
        sfx,
        normalizeSfx,
        ({ id }) => id,
        sortByOrderAndId,
      ),
    },
  };
}

function normalizeCompletion(value: unknown): StudioWriterRoomCompletion {
  const root = isRecord(value) ? value : {};
  const completion = isRecord(root.completion) ? root.completion : {};
  const completedStages = new Set(
    Array.isArray(root.completedStages)
      ? root.completedStages.filter((stage): stage is StudioWriterRoomStage =>
          STUDIO_WRITER_ROOM_STAGES.includes(stage as StudioWriterRoomStage),
        )
      : [],
  );
  const result = { ...EMPTY_COMPLETION };
  for (const stage of STUDIO_WRITER_ROOM_STAGES) {
    const camelStage = stage === "episode-outline"
      ? "episodeOutline"
      : stage === "panel-plan"
        ? "panelPlan"
        : stage === "dialogue-sfx"
          ? "dialogueSfx"
          : stage;
    result[stage] = completion[stage] === true || completion[camelStage] === true || completedStages.has(stage);
  }
  return result;
}

export function normalizeSuggestion(
  value: unknown,
  document: StudioWriterRoomDocument,
): StudioWriterRoomSuggestion | null {
  if (!isRecord(value)) return null;
  const id = normalizeSafeId(value.id ?? value.suggestionId);
  const targetPath = normalizeText(value.targetPath ?? value.path, 500);
  const target = parseTargetPath(targetPath);
  if (!id || !target) return null;
  const actualValue = findTargetValue(document, target);
  if (actualValue === undefined) return null;
  const currentValue = coerceTargetValue(
    target,
    Object.hasOwn(value, "currentValue") ? value.currentValue : actualValue,
  );
  const proposedValue = coerceTargetValue(
    target,
    value.proposedValue ?? value.proposal ?? value.value,
  );
  if (currentValue === undefined || proposedValue === undefined) return null;
  const status = STUDIO_WRITER_ROOM_SUGGESTION_STATUSES.includes(
    value.status as StudioWriterRoomSuggestionStatus,
  )
    ? (value.status as StudioWriterRoomSuggestionStatus)
    : "pending";
  const createdAt = normalizeTimestamp(value.createdAt);
  const resolvedAt = status === "pending"
    ? undefined
    : normalizeTimestamp(value.resolvedAt, createdAt);
  const provenanceRef = normalizeProvenanceRef(value.provenanceRef);
  return StudioWriterRoomSuggestionSchema.parse({
    id,
    targetPath,
    currentValue,
    proposedValue,
    rationale: normalizeText(
      value.rationale ?? value.reason,
      STUDIO_WRITER_ROOM_LIMITS.maxRationaleLength,
    ),
    status,
    ...(provenanceRef ? { provenanceRef } : {}),
    createdAt,
    ...(resolvedAt ? { resolvedAt } : {}),
  });
}

export function suggestionCandidates(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return [];
  return Array.isArray(value.suggestions)
    ? value.suggestions
    : Array.isArray(value.reviews)
      ? value.reviews
      : [];
}

function normalizeSuggestions(
  value: unknown,
  document: StudioWriterRoomDocument,
): StudioWriterRoomSuggestion[] {
  const ids = new Set<string>();
  const result: StudioWriterRoomSuggestion[] = [];
  for (const candidate of suggestionCandidates(value)) {
    const suggestion = normalizeSuggestion(candidate, document);
    if (!suggestion || ids.has(suggestion.id)) continue;
    ids.add(suggestion.id);
    result.push(suggestion);
  }
  return result.sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
}

function normalizeDecision(
  value: unknown,
  document: StudioWriterRoomDocument,
): StudioWriterRoomDecision | undefined {
  if (!isRecord(value) || (value.kind !== "accept" && value.kind !== "reject")) return undefined;
  const decidedAt = normalizeTimestamp(value.decidedAt);
  const knownSuggestions = new Map(document.suggestions.map((suggestion) => [suggestion.id, suggestion]));
  const stateCandidates = Array.isArray(value.suggestionStates) ? value.suggestionStates : [];
  if (stateCandidates.length > STUDIO_WRITER_ROOM_LIMITS.maxDecisionBatch) {
    throw new StudioWriterRoomAdmissionError();
  }
  const stateIds = new Set<string>();
  const suggestionStates: StudioWriterRoomDecision["suggestionStates"] = [];
  for (const candidate of stateCandidates) {
    if (!isRecord(candidate)) continue;
    const id = normalizeSafeId(candidate.id);
    if (!id || !knownSuggestions.has(id) || stateIds.has(id)) continue;
    stateIds.add(id);
    const status = STUDIO_WRITER_ROOM_SUGGESTION_STATUSES.includes(
      candidate.status as StudioWriterRoomSuggestionStatus,
    )
      ? (candidate.status as StudioWriterRoomSuggestionStatus)
      : "pending";
    const resolvedAt = typeof candidate.resolvedAt === "string"
      ? normalizeTimestamp(candidate.resolvedAt)
      : undefined;
    suggestionStates.push({ id, status, ...(resolvedAt ? { resolvedAt } : {}) });
  }
  if (suggestionStates.length === 0) return undefined;
  const targetCandidates = Array.isArray(value.targetValues) ? value.targetValues : [];
  if (targetCandidates.length > STUDIO_WRITER_ROOM_LIMITS.maxDecisionBatch) {
    throw new StudioWriterRoomAdmissionError();
  }
  const targetPaths = new Set<string>();
  const targetValues: StudioWriterRoomDecision["targetValues"] = [];
  for (const candidate of targetCandidates) {
    if (!isRecord(candidate)) continue;
    const targetPath = normalizeText(candidate.targetPath, 500);
    const target = parseTargetPath(targetPath);
    if (!target || targetPaths.has(targetPath) || findTargetValue(document, target) === undefined) continue;
    const normalizedValue = coerceTargetValue(target, candidate.value);
    if (normalizedValue === undefined) continue;
    targetPaths.add(targetPath);
    targetValues.push({ targetPath, value: normalizedValue });
  }
  if (value.kind === "accept" && targetValues.length === 0) return undefined;
  return StudioWriterRoomDecisionSchema.parse({
    kind: value.kind,
    suggestionStates,
    targetValues,
    decidedAt,
  });
}

export function finalized(document: StudioWriterRoomDocument): StudioWriterRoomDocument {
  const parsed = StudioWriterRoomDocumentSchema.parse(document);
  const { bytes } = utf8Serialized(parsed);
  if (bytes > STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes) {
    throw new StudioWriterRoomCapacityError();
  }
  return parsed;
}

export function createEmptyStudioWriterRoomDocument(): StudioWriterRoomDocument {
  return {
    version: STUDIO_WRITER_ROOM_VERSION,
    stages: {
      ...EMPTY_STAGES,
      premise: { ...EMPTY_STAGES.premise, characterIds: [] },
      synopsis: { ...EMPTY_STAGES.synopsis, characterIds: [] },
      "episode-outline": { ...EMPTY_STAGES["episode-outline"], characterIds: [] },
      beats: { items: [] },
      scenes: { items: [] },
      "panel-plan": { items: [] },
      "dialogue-sfx": { dialogue: [], sfx: [] },
    },
    completion: { ...EMPTY_COMPLETION },
    suggestions: [],
  };
}

/**
 * Migrates current v1 and conservative unversioned aliases. Ordinary malformed JSON and explicit
 * future versions retain the legacy empty-document fallback. Unscannable, cyclic, sparse or
 * over-budget inputs throw typed errors so callers cannot mistake an empty/truncated value for
 * committed document authority.
 */
export function normalizeStudioWriterRoomDocument(value: unknown): StudioWriterRoomDocument {
  const decoded = decodeSource(value);
  if (!isRecord(decoded)) return createEmptyStudioWriterRoomDocument();
  if (typeof decoded.version === "number" && decoded.version > STUDIO_WRITER_ROOM_VERSION) {
    return createEmptyStudioWriterRoomDocument();
  }
  const stages = normalizeStages(decoded);
  const base: StudioWriterRoomDocument = {
    version: STUDIO_WRITER_ROOM_VERSION,
    stages,
    completion: normalizeCompletion(decoded),
    suggestions: [],
  };
  const suggestions = normalizeSuggestions(decoded, base);
  const withSuggestions: StudioWriterRoomDocument = { ...base, suggestions };
  const lastDecision = normalizeDecision(decoded.lastDecision, withSuggestions);
  const result = lastDecision ? { ...withSuggestions, lastDecision } : withSuggestions;
  return finalized(result);
}

export function studioWriterRoomHasContent(value: unknown): boolean {
  const document = normalizeStudioWriterRoomDocument(value);
  return (
    document.suggestions.length > 0 ||
    Object.values(document.completion).some(Boolean) ||
    document.stages.premise.text.length > 0 ||
    document.stages.premise.characterIds.length > 0 ||
    document.stages.synopsis.text.length > 0 ||
    document.stages.synopsis.characterIds.length > 0 ||
    document.stages["episode-outline"].title.length > 0 ||
    document.stages["episode-outline"].summary.length > 0 ||
    document.stages["episode-outline"].characterIds.length > 0 ||
    document.stages.beats.items.length > 0 ||
    document.stages.scenes.items.length > 0 ||
    document.stages["panel-plan"].items.length > 0 ||
    document.stages["dialogue-sfx"].dialogue.length > 0 ||
    document.stages["dialogue-sfx"].sfx.length > 0
  );
}
