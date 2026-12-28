import {
  STUDIO_WRITER_ROOM_STAGES,
  STUDIO_WRITER_ROOM_LIMITS,
  StudioWriterRoomDocumentSchema,
  type StudioWriterRoomStage,
  type StudioWriterRoomSuggestionValue,
  type StudioWriterRoomSuggestion,
  type StudioWriterRoomDecision,
  type StudioWriterRoomDocument,
} from "@toonstudio/contracts/studio-writer-room";
import { StudioWriterRoomError } from "./status-i18n/studio-writer-room-error";
import {
  StudioWriterRoomAdmissionError,
  StudioWriterRoomCapacityError,
  createEmptyStudioWriterRoomDocument,
  decodeSource,
  finalized,
  inspectSourceWithinByteBudget,
  normalizeStages,
  normalizeStudioWriterRoomDocument,
  normalizeSuggestion,
  suggestionCandidates,
  utf8Serialized,
} from "./writer-room/studio-writer-room-normalize";
import {
  cloneSuggestionValue,
  coerceTargetValue,
  findTargetValue,
  isRecord,
  normalizeProvenanceRef,
  normalizeSafeId,
  normalizeText,
  parseTargetPath,
  replaceAllowlistedItemField,
  type ParsedTargetPath,
} from "./writer-room/studio-writer-room-target-path";

export {
  STUDIO_WRITER_ROOM_LIMITS, STUDIO_WRITER_ROOM_SFX_EMPHASIS, STUDIO_WRITER_ROOM_SFX_SCALES,
  STUDIO_WRITER_ROOM_STAGES, STUDIO_WRITER_ROOM_SUGGESTION_STATUSES, STUDIO_WRITER_ROOM_VERSION,
  StudioWriterRoomBeatSchema, StudioWriterRoomCaptureRequestSchema, StudioWriterRoomCaptureResponseSchema,
  StudioWriterRoomCaptureSubjectSchema, StudioWriterRoomCompletionSchema, StudioWriterRoomDecisionSchema,
  StudioWriterRoomDialogueSchema, StudioWriterRoomDocumentSchema, StudioWriterRoomEpisodeOutlineSchema,
  StudioWriterRoomPanelSchema, StudioWriterRoomPremiseSchema, StudioWriterRoomSafeIdSchema,
  StudioWriterRoomSceneSchema, StudioWriterRoomSfxSchema, StudioWriterRoomSfxStyleSchema,
  StudioWriterRoomStagesSchema, StudioWriterRoomSuggestionSchema, StudioWriterRoomSuggestionValueSchema,
  StudioWriterRoomSynopsisSchema,
} from "@toonstudio/contracts/studio-writer-room";
export type {
  StudioWriterRoomBeat, StudioWriterRoomCaptureRequest, StudioWriterRoomCaptureResponse,
  StudioWriterRoomCompletion, StudioWriterRoomDecision, StudioWriterRoomDialogue, StudioWriterRoomDocument,
  StudioWriterRoomEpisodeOutline, StudioWriterRoomPanel, StudioWriterRoomPremise, StudioWriterRoomScene,
  StudioWriterRoomSfx, StudioWriterRoomStage, StudioWriterRoomStages, StudioWriterRoomSuggestion,
  StudioWriterRoomSuggestionStatus, StudioWriterRoomSuggestionValue, StudioWriterRoomSynopsis,
} from "@toonstudio/contracts/studio-writer-room";
export { StudioWriterRoomError, type StudioWriterRoomErrorCode } from "./status-i18n/studio-writer-room-error";
export {
  StudioWriterRoomAdmissionError,
  StudioWriterRoomCapacityError,
  createEmptyStudioWriterRoomDocument,
  normalizeStudioWriterRoomDocument,
  studioWriterRoomHasContent,
} from "./writer-room/studio-writer-room-normalize";
export { isStudioWriterRoomTargetPath } from "./writer-room/studio-writer-room-target-path";

export type StudioWriterRoomAdmissionFailureReason =
  | "unsafe-or-unbounded-input"
  | "byte-budget-exceeded"
  | "invalid-document";

/**
 * Atomic admission result for a canonical Writer Room document. A rejected receipt always returns
 * the caller-supplied committed document by identity; no normalized prefix becomes authority.
 */
export type StudioWriterRoomDocumentAdmissionReceipt =
  | Readonly<{
      kind: "accepted";
      document: StudioWriterRoomDocument;
      serialized: string;
      serializedBytes: number;
      maximumSerializedBytes: typeof STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes;
    }>
  | Readonly<{
      kind: "rejected";
      reason: StudioWriterRoomAdmissionFailureReason;
      document: StudioWriterRoomDocument;
      serializedBytes: number | null;
      maximumSerializedBytes: typeof STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes;
    }>;

export interface StudioWriterRoomSuggestionInput {
  id: string;
  targetPath: string;
  proposedValue: unknown;
  rationale: string;
  provenanceRef?: string;
  createdAt: string;
}

export interface StudioWriterRoomProgress {
  completedStages: StudioWriterRoomStage[];
  incompleteStages: StudioWriterRoomStage[];
  completedCount: number;
  totalStages: typeof STUDIO_WRITER_ROOM_STAGES.length;
  percent: number;
  nextStage: StudioWriterRoomStage | null;
}

function operationTimestamp(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new StudioWriterRoomError("invalidTimestamp");
  return new Date(timestamp).toISOString();
}

function applyTargetValue(
  document: StudioWriterRoomDocument,
  target: ParsedTargetPath,
  value: StudioWriterRoomSuggestionValue,
): StudioWriterRoomDocument {
  if (target.stage === "premise" || target.stage === "synopsis" || target.stage === "episode-outline") {
    return StudioWriterRoomDocumentSchema.parse({
      ...document,
      stages: {
        ...document.stages,
        [target.stage]: {
          ...document.stages[target.stage],
          [target.field]: cloneSuggestionValue(value),
        },
      },
    });
  }
  const itemId = target.itemId;
  if (!itemId) return document;
  if (target.stage === "beats") {
    return StudioWriterRoomDocumentSchema.parse({
      ...document,
      stages: {
        ...document.stages,
        beats: {
          items: document.stages.beats.items.map((item) =>
            item.id === itemId ? replaceAllowlistedItemField(item, target, value) : item,
          ),
        },
      },
    });
  }
  if (target.stage === "scenes") {
    return StudioWriterRoomDocumentSchema.parse({
      ...document,
      stages: {
        ...document.stages,
        scenes: {
          items: document.stages.scenes.items.map((item) =>
            item.id === itemId ? replaceAllowlistedItemField(item, target, value) : item,
          ),
        },
      },
    });
  }
  if (target.stage === "panel-plan") {
    return StudioWriterRoomDocumentSchema.parse({
      ...document,
      stages: {
        ...document.stages,
        "panel-plan": {
          items: document.stages["panel-plan"].items.map((item) =>
            item.id === itemId ? replaceAllowlistedItemField(item, target, value) : item,
          ),
        },
      },
    });
  }
  if (target.collection === "dialogue") {
    return StudioWriterRoomDocumentSchema.parse({
      ...document,
      stages: {
        ...document.stages,
        "dialogue-sfx": {
          ...document.stages["dialogue-sfx"],
          dialogue: document.stages["dialogue-sfx"].dialogue.map((item) =>
            item.id === itemId ? replaceAllowlistedItemField(item, target, value) : item,
          ),
        },
      },
    });
  }
  return StudioWriterRoomDocumentSchema.parse({
    ...document,
    stages: {
      ...document.stages,
      "dialogue-sfx": {
        ...document.stages["dialogue-sfx"],
        sfx: document.stages["dialogue-sfx"].sfx.map((item) =>
          item.id === itemId ? replaceAllowlistedItemField(item, target, value) : item,
        ),
      },
    },
  });
}

function valuesEqual(
  left: StudioWriterRoomSuggestionValue,
  right: StudioWriterRoomSuggestionValue,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function retainedDocumentSerializedBytes(document: StudioWriterRoomDocument): number | null {
  try {
    const inspected = inspectSourceWithinByteBudget(document);
    const parsed = StudioWriterRoomDocumentSchema.safeParse(inspected);
    return parsed.success ? utf8Serialized(parsed.data).bytes : null;
  } catch {
    return null;
  }
}

function rejectedDocumentReceipt(
  document: StudioWriterRoomDocument,
  cause: unknown,
): StudioWriterRoomDocumentAdmissionReceipt {
  const reason: StudioWriterRoomAdmissionFailureReason = cause instanceof StudioWriterRoomCapacityError
    ? "byte-budget-exceeded"
    : cause instanceof StudioWriterRoomAdmissionError
      ? "unsafe-or-unbounded-input"
      : "invalid-document";
  return Object.freeze({
    kind: "rejected",
    reason,
    document,
    serializedBytes: retainedDocumentSerializedBytes(document),
    maximumSerializedBytes: STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes,
  });
}

/**
 * Atomically admits one complete Writer Room authority document by canonical UTF-8 bytes.
 * Rejection returns `retainedDocument` unchanged by identity and never exposes a normalized prefix.
 */
export function admitStudioWriterRoomDocument(
  value: unknown,
  retainedDocument: StudioWriterRoomDocument = createEmptyStudioWriterRoomDocument(),
): StudioWriterRoomDocumentAdmissionReceipt {
  try {
    const document = normalizeStudioWriterRoomDocument(value);
    const { serialized, bytes: serializedBytes } = utf8Serialized(document);
    return Object.freeze({
      kind: "accepted",
      document,
      serialized,
      serializedBytes,
      maximumSerializedBytes: STUDIO_WRITER_ROOM_LIMITS.maxSerializedBytes,
    });
  } catch (cause) {
    return rejectedDocumentReceipt(retainedDocument, cause);
  }
}

export function serializeStudioWriterRoomDocument(value: unknown): string {
  return utf8Serialized(normalizeStudioWriterRoomDocument(value)).serialized;
}

/**
 * Atomically admits one stage edit. Byte/structure rejection retains the exact committed document
 * object so UI callers can report pressure without accidentally publishing a truncated draft.
 */
export function admitStudioWriterRoomStage(
  document: StudioWriterRoomDocument,
  stage: StudioWriterRoomStage,
  stageContent: unknown,
): StudioWriterRoomDocumentAdmissionReceipt {
  if (!STUDIO_WRITER_ROOM_STAGES.includes(stage)) {
    return rejectedDocumentReceipt(document, new StudioWriterRoomAdmissionError());
  }
  const currentReceipt = admitStudioWriterRoomDocument(document, document);
  if (currentReceipt.kind === "rejected") return currentReceipt;
  try {
    const inspectedStageContent = inspectSourceWithinByteBudget(stageContent);
    const stages = normalizeStages({
      stages: { ...currentReceipt.document.stages, [stage]: inspectedStageContent },
    });
    return admitStudioWriterRoomDocument({
      ...currentReceipt.document,
      stages,
      lastDecision: undefined,
    }, document);
  } catch (cause) {
    return rejectedDocumentReceipt(document, cause);
  }
}

/**
 * @deprecated Compatibility-only document return. Product callers must consume
 * `admitStudioWriterRoomStage` so a rejected receipt and retained identity remain observable.
 */
export function replaceStudioWriterRoomStage(
  value: unknown,
  stage: StudioWriterRoomStage,
  stageContent: unknown,
): StudioWriterRoomDocument {
  const document = normalizeStudioWriterRoomDocument(value);
  return admitStudioWriterRoomStage(document, stage, stageContent).document;
}

export function setStudioWriterRoomStageCompleted(
  value: unknown,
  stage: StudioWriterRoomStage,
  completed: boolean,
): StudioWriterRoomDocument {
  if (!STUDIO_WRITER_ROOM_STAGES.includes(stage)) throw new StudioWriterRoomError("unknownStage");
  const document = normalizeStudioWriterRoomDocument(value);
  return finalized({
    ...document,
    completion: { ...document.completion, [stage]: completed === true },
  });
}

export function computeStudioWriterRoomProgress(value: unknown): StudioWriterRoomProgress {
  const document = normalizeStudioWriterRoomDocument(value);
  const completedStages = STUDIO_WRITER_ROOM_STAGES.filter((stage) => document.completion[stage]);
  const incompleteStages = STUDIO_WRITER_ROOM_STAGES.filter((stage) => !document.completion[stage]);
  return {
    completedStages,
    incompleteStages,
    completedCount: completedStages.length,
    totalStages: STUDIO_WRITER_ROOM_STAGES.length,
    percent: Math.round((completedStages.length / STUDIO_WRITER_ROOM_STAGES.length) * 100),
    nextStage: incompleteStages[0] ?? null,
  };
}

export function addStudioWriterRoomSuggestion(
  value: unknown,
  input: StudioWriterRoomSuggestionInput,
): StudioWriterRoomDocument {
  const document = normalizeStudioWriterRoomDocument(value);
  const inspectedInput = inspectSourceWithinByteBudget(input);
  if (!isRecord(inspectedInput)) throw new StudioWriterRoomAdmissionError();
  const id = normalizeSafeId(inspectedInput.id);
  if (!id) throw new StudioWriterRoomError("invalidSuggestionId");
  if (document.suggestions.some((suggestion) => suggestion.id === id)) return document;
  const targetPath = normalizeText(inspectedInput.targetPath, 500);
  const target = parseTargetPath(targetPath);
  if (!target) throw new StudioWriterRoomError("targetNotAllowed");
  const currentValue = findTargetValue(document, target);
  if (currentValue === undefined) throw new StudioWriterRoomError("targetMissing");
  const proposedValue = coerceTargetValue(target, inspectedInput.proposedValue);
  if (proposedValue === undefined) throw new StudioWriterRoomError("valueMismatch");
  if (valuesEqual(currentValue, proposedValue)) throw new StudioWriterRoomError("sameValue");
  const rationale = normalizeText(
    inspectedInput.rationale,
    STUDIO_WRITER_ROOM_LIMITS.maxRationaleLength,
  );
  const provenanceRef = inspectedInput.provenanceRef === undefined
    ? undefined
    : normalizeProvenanceRef(inspectedInput.provenanceRef);
  if (inspectedInput.provenanceRef !== undefined && !provenanceRef) {
    throw new StudioWriterRoomError("invalidSourceRef");
  }
  const suggestion: StudioWriterRoomSuggestion = {
    id,
    targetPath,
    currentValue: cloneSuggestionValue(currentValue),
    proposedValue,
    rationale,
    status: "pending",
    ...(provenanceRef ? { provenanceRef } : {}),
    createdAt: operationTimestamp(
      typeof inspectedInput.createdAt === "string" ? inspectedInput.createdAt : "",
    ),
  };
  return finalized({
    ...document,
    suggestions: [...document.suggestions, suggestion].sort(
      (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
    ),
  });
}

/** Existing IDs always win, so an explicitly rejected suggestion cannot be revived by an import. */
export function mergeStudioWriterRoomSuggestions(
  value: unknown,
  incoming: unknown,
): StudioWriterRoomDocument {
  const document = normalizeStudioWriterRoomDocument(value);
  const decoded = decodeSource(incoming);
  if (decoded === null) return document;
  const ids = new Set(document.suggestions.map(({ id }) => id));
  const suggestions = document.suggestions.slice();
  for (const candidate of suggestionCandidates(decoded)) {
    const normalized = normalizeSuggestion(candidate, document);
    if (!normalized || ids.has(normalized.id)) continue;
    ids.add(normalized.id);
    suggestions.push(normalized);
  }
  suggestions.sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
  return finalized({ ...document, suggestions });
}

function decideSuggestions(
  value: unknown,
  suggestionIds: readonly string[],
  kind: "accept" | "reject",
  decidedAtInput: string,
): StudioWriterRoomDocument {
  const inspectedSuggestionIds = inspectSourceWithinByteBudget(suggestionIds);
  if (!Array.isArray(inspectedSuggestionIds)) throw new StudioWriterRoomAdmissionError();
  if (inspectedSuggestionIds.length > STUDIO_WRITER_ROOM_LIMITS.maxDecisionBatch) {
    throw new StudioWriterRoomError("batchLimit", { max: String(STUDIO_WRITER_ROOM_LIMITS.maxDecisionBatch) });
  }
  const document = normalizeStudioWriterRoomDocument(value);
  const decidedAt = operationTimestamp(decidedAtInput);
  const requestedIds = new Set<string>();
  for (const candidate of inspectedSuggestionIds) {
    const id = normalizeSafeId(candidate);
    if (id) requestedIds.add(id);
  }
  const selected = document.suggestions.filter(
    (suggestion) => requestedIds.has(suggestion.id) && suggestion.status === "pending",
  );
  if (selected.length === 0) return document;

  let working = document;
  const targetValues: StudioWriterRoomDecision["targetValues"] = [];
  if (kind === "accept") {
    const targetPaths = new Set<string>();
    for (const suggestion of selected) {
      if (targetPaths.has(suggestion.targetPath)) {
        throw new StudioWriterRoomError("duplicateFieldInBatch");
      }
      const target = parseTargetPath(suggestion.targetPath);
      if (!target) throw new StudioWriterRoomError("batchTargetInvalid");
      const currentValue = findTargetValue(document, target);
      if (currentValue === undefined || !valuesEqual(currentValue, suggestion.currentValue)) {
        throw new StudioWriterRoomError("targetChanged");
      }
      const proposedValue = coerceTargetValue(target, suggestion.proposedValue);
      if (proposedValue === undefined) throw new StudioWriterRoomError("batchValueMismatch");
      targetPaths.add(suggestion.targetPath);
      targetValues.push({ targetPath: suggestion.targetPath, value: cloneSuggestionValue(currentValue) });
    }
    for (const suggestion of selected) {
      const target = parseTargetPath(suggestion.targetPath);
      if (target) working = applyTargetValue(working, target, suggestion.proposedValue);
    }
  }

  const selectedIds = new Set(selected.map(({ id }) => id));
  const suggestionStates: StudioWriterRoomDecision["suggestionStates"] = selected.map(
    ({ id, status, resolvedAt }) => ({ id, status, ...(resolvedAt ? { resolvedAt } : {}) }),
  );
  const suggestions = working.suggestions.map((suggestion) =>
    selectedIds.has(suggestion.id)
      ? { ...suggestion, status: kind === "accept" ? "accepted" as const : "rejected" as const, resolvedAt: decidedAt }
      : suggestion,
  );
  return finalized({
    ...working,
    suggestions,
    lastDecision: { kind, suggestionStates, targetValues, decidedAt },
  });
}

export function acceptStudioWriterRoomSuggestion(
  value: unknown,
  suggestionId: string,
  decidedAt: string,
): StudioWriterRoomDocument {
  return decideSuggestions(value, [suggestionId], "accept", decidedAt);
}

export function rejectStudioWriterRoomSuggestion(
  value: unknown,
  suggestionId: string,
  decidedAt: string,
): StudioWriterRoomDocument {
  return decideSuggestions(value, [suggestionId], "reject", decidedAt);
}

export function acceptStudioWriterRoomSuggestions(
  value: unknown,
  suggestionIds: readonly string[],
  decidedAt: string,
): StudioWriterRoomDocument {
  return decideSuggestions(value, suggestionIds, "accept", decidedAt);
}

export function rejectStudioWriterRoomSuggestions(
  value: unknown,
  suggestionIds: readonly string[],
  decidedAt: string,
): StudioWriterRoomDocument {
  return decideSuggestions(value, suggestionIds, "reject", decidedAt);
}

/** Reverts only the most recent explicit accept/reject decision and deliberately provides no redo. */
export function undoLastStudioWriterRoomDecision(value: unknown): StudioWriterRoomDocument {
  const document = normalizeStudioWriterRoomDocument(value);
  const decision = document.lastDecision;
  if (!decision) return document;
  let working = document;
  for (const previous of decision.targetValues) {
    const target = parseTargetPath(previous.targetPath);
    if (target && findTargetValue(working, target) !== undefined) {
      working = applyTargetValue(working, target, previous.value);
    }
  }
  const previousStates = new Map(decision.suggestionStates.map((state) => [state.id, state]));
  const suggestions = working.suggestions.map((suggestion) => {
    const previous = previousStates.get(suggestion.id);
    if (!previous) return suggestion;
    const { resolvedAt: _resolvedAt, ...withoutResolvedAt } = suggestion;
    return {
      ...withoutResolvedAt,
      status: previous.status,
      ...(previous.resolvedAt ? { resolvedAt: previous.resolvedAt } : {}),
    };
  });
  const { lastDecision: _lastDecision, ...withoutDecision } = working;
  return finalized({ ...withoutDecision, suggestions });
}
