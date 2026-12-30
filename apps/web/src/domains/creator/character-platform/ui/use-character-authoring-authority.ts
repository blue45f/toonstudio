import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useApp } from "@/shared/lib/store";
import { createCharacterDocumentSave } from "../document/character-document-save";
import {
  CharacterAuthoringAuthority,
  type CharacterAuthoringCommand,
  type CharacterAuthoringReceipt,
  type CharacterAuthoringSessionEdit,
} from "../application/character-authoring-authority";
import {
  getCharacterDocumentV3Repository,
  type CharacterDocumentV3Repository,
} from "../document/character-document-repository";
import {
  parseCharacterDocumentV3,
  serializeCharacterDocumentV3,
  type CharacterDocumentV3,
} from "../document/character-document-document";
import {
  createCharacterPlacementSession, readCharacterPlacementContext, recallCharacterAppearance,
  type CharacterPlacementScene, type ProjectPlacementFingers,
} from "../document/character-placement-session";
import {
  isStudioLocalDatabaseOwnershipBusyError,
  STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT,
  studioLocalDatabaseOwnershipBusyUserMessage,
} from "../../workspace/local-database-ownership";

export type CharacterAuthoringPersistenceStatus =
  | "loading"
  | "ready"
  | "saving"
  | "saved"
  | "error";

/** 캡처용 조합은 원본을 읽기만 한다. 의상은 현재 모델의 장식과 겹쳐 입은 옷을 먼저 검사한다. */
export type CharacterPartCapture = { readonly part: "hair" } | {
  readonly part: "outfit";
  readonly prepareOutfit: (cut: CharacterDocumentV3, saved: CharacterDocumentV3) => CharacterDocumentV3;
};

export interface UseCharacterAuthoringAuthorityOptions {
  readonly repository?: CharacterDocumentV3Repository;
  readonly autosave?: boolean;
  readonly placementScene?: CharacterPlacementScene;
  readonly capturePart?: CharacterPartCapture;
  readonly projectPlacementFingers?: ProjectPlacementFingers;
  readonly modelBaseYaw?: number;
  readonly enabled?: boolean;
  readonly synchronizeProjection?: boolean;
  readonly lockedPoseBones?: readonly string[];
  readonly initializeDocument?: (projection: CharacterDocumentV3) => Promise<CharacterDocumentV3>;
}

export interface CharacterAuthoringAuthorityHookResult {
  readonly authority: CharacterAuthoringAuthority;
  readonly snapshot: ReturnType<CharacterAuthoringAuthority["getSnapshot"]>;
  readonly persistenceStatus: CharacterAuthoringPersistenceStatus;
  readonly persistenceError: string | null;
  readonly hydrated: boolean;
  readonly dispatch: (command: CharacterAuthoringCommand) => CharacterAuthoringReceipt;
  readonly beginPreview: (command: CharacterAuthoringCommand) => CharacterAuthoringReceipt;
  readonly cancelPreview: () => boolean;
  readonly commitPreview: () => CharacterAuthoringReceipt | null;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly exportJson: () => string;
  readonly importJson: (raw: string, sessionEdit?: CharacterAuthoringSessionEdit) => Promise<boolean>;
  readonly saveNow: () => Promise<boolean>;
  readonly retryRestore: () => void;
  readonly restoreRequired?: boolean;
  /** 다른 컷과 저장이 충돌할 때에만 사용자가 최신 원본을 다시 열 수 있다. */
  readonly openLatest?: (expected: CharacterDocumentV3) => Promise<boolean>;
  readonly setRuntimeSyncPending: (owner: string, pending: boolean) => void;
}

function lastCompatibilityFingerprint(document: CharacterDocumentV3): string | null {
  const receipt = [...document.sourceReceipts].reverse().find((item) =>
    item.kind === "compatibility-projection"
  );
  return typeof receipt?.sourceFingerprint === "string"
    ? receipt.sourceFingerprint
    : null;
}

/** 다른 손가락의 굽힘에 따라 모델 축 추론이 달라져도 고정한 마디의 실제 회전은 그대로 둔다. */
function withLockedRotations(
  current: CharacterDocumentV3,
  projection: CharacterDocumentV3,
  locked: readonly string[] = [],
): CharacterDocumentV3 {
  const fixed = current.pose.fixedControllers.filter(pin => pin.lockRotation).map(pin => pin.bone);
  if (!fixed.length && !locked.length) return projection;
  const bones = { ...projection.pose.bones };
  for (const name of [...fixed, ...locked]) {
    const original = current.pose.bones[name];
    if (original) bones[name] = original;
    else delete bones[name];
  }
  return { ...projection, pose: { ...projection.pose, bones } };
}

function syncCommand(
  current: CharacterDocumentV3,
  projection: CharacterDocumentV3,
  sourceFingerprint: string,
  sequence: number,
  previousProjection?: CharacterDocumentV3,
): CharacterAuthoringCommand {
  return {
    commandId: `character.compatibility-sync/${sequence}`,
    label: "호환 런타임 상태 동기화",
    source: "system",
    expectedDocumentId: current.documentId,
    expectedRevision: current.revision,
    operations: [{
      kind: "sync-compatibility-projection",
      projection,
      sourceFingerprint,
      previousProjection,
    }],
  };
}

export function useCharacterAuthoringAuthority(
  projection: CharacterDocumentV3,
  sourceFingerprint: string,
  options: UseCharacterAuthoringAuthorityOptions = {},
): CharacterAuthoringAuthorityHookResult {
  const repository = options.repository ?? getCharacterDocumentV3Repository();
  const autosave = options.autosave !== false;
  const user = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const linkedCut = options.placementScene?.characterDocumentId === projection.documentId;
  const part = options.capturePart?.part;
  const partial = part !== undefined;
  // 같은 원본에서 복제한 컷도 그림이나 손의 출처가 다르면 편집 세션을 분리한다.
  const placement = linkedCut ? options.placementScene : undefined;
  const placementKey = useMemo(() => part ? JSON.stringify([part, placement]) : placement && JSON.stringify([
    placement.characterDrawing, placement.presetHands, placement.pose?.fingerOverrides,
  ]), [placement, part]);
  const placed = useRef(options);
  placed.current = options;
  const enabled = options.enabled !== false;
  const initializeRef = useRef(options.initializeDocument);
  initializeRef.current = options.initializeDocument;
  const holder = useRef<{
    readonly user: typeof user;
    readonly authGeneration: typeof authGeneration;
    readonly documentId: string;
    readonly authority: CharacterAuthoringAuthority;
    readonly modelId: string;
    readonly linkedCut: boolean;
    readonly placementKey: string | undefined;
  } | null>(null);
  if (!holder.current || holder.current.user !== user || holder.current.authGeneration !== authGeneration
    || holder.current.documentId !== projection.documentId
    || holder.current.modelId !== projection.model.assetId || holder.current.linkedCut !== linkedCut
    || holder.current.placementKey !== placementKey) {
    holder.current = {
      user, authGeneration,
      documentId: projection.documentId,
      modelId: projection.model.assetId,
      linkedCut,
      placementKey,
      authority: new CharacterAuthoringAuthority(projection),
    };
  }
  const authority = holder.current.authority;
  const projectionRef = useRef(projection);
  projectionRef.current = projection;
  const fingerprintRef = useRef(sourceFingerprint);
  fingerprintRef.current = sourceFingerprint;
  const [hydrationOwner, setHydrationOwner] = useState<{
    readonly authority: CharacterAuthoringAuthority;
    readonly repository: CharacterDocumentV3Repository;
    readonly placement: ReturnType<typeof createCharacterPlacementSession> | null;
    readonly sessionOnly?: boolean;
    readonly provisional?: CharacterDocumentV3;
    readonly writer?: ReturnType<typeof createCharacterDocumentSave>;
    readonly reconnect?: (seed: CharacterDocumentV3, stored: CharacterDocumentV3 | null) => void;
  } | null>(null);
  const hydrationRef = useRef<typeof hydrationOwner>(null);
  const hydrated = enabled && hydrationOwner?.authority === authority && hydrationOwner.repository === repository;
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const persistedDocumentRef = useRef<CharacterDocumentV3 | null>(null);
  const synchronizedFingerprintRef = useRef<string | null>(null);
  const synchronizedProjectionRef = useRef<CharacterDocumentV3 | null>(null);
  const runtimeSyncOwners = useRef(new Set<string>());
  const [persistenceStatus, setPersistenceStatus] =
    useState<CharacterAuthoringPersistenceStatus>("loading");
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const generationRef = useRef(0);
  const syncSequenceRef = useRef(1);
  const saveGenerationRef = useRef(0);
  const retrySaveRef = useRef(false);
  const pendingSave = useRef<{
    owner: NonNullable<typeof hydrationOwner>;
    document: CharacterDocumentV3;
    result: Promise<boolean>;
  } | null>(null);
  const conflictingOwnerRef = useRef<typeof hydrationOwner>(null);
  const [conflictingOwner, setConflictingOwner] = useState<typeof hydrationOwner>(null);

  const snapshot = useSyncExternalStore(
    authority.subscribe,
    authority.getSnapshot,
    authority.getSnapshot,
  );

  useEffect(() => {
    const generation = ++generationRef.current;
    let active = true;
    let settled = false;
    let openingCut = false;
    let provisionalHydration: Promise<void> | null = null;
    let provisionalDocument: CharacterDocumentV3 | null = null;
    ++saveGenerationRef.current;
    retrySaveRef.current = false;
    pendingSave.current = null;
    conflictingOwnerRef.current = null;
    setConflictingOwner(null);
    hydrationRef.current = null;
    persistedDocumentRef.current = null;
    synchronizedFingerprintRef.current = null;
    runtimeSyncOwners.current.clear();
    setHydrationOwner(null);
    setPersistenceStatus("loading");
    setPersistenceError(null);
    if (!enabled) return;

    const resolveSeedDocument = async (fallback: CharacterDocumentV3): Promise<CharacterDocumentV3> => {
      if (!initializeRef.current) return fallback;
      try {
        return await initializeRef.current(fallback);
      } catch {
        return fallback;
      }
    };

    const current = () => active && generation === generationRef.current && holder.current?.authority === authority;
    const openPlacement = (seed: CharacterDocumentV3, stored: boolean) => {
      const { placementScene: scene, modelBaseYaw = 0, projectPlacementFingers } = placed.current;
      return linkedCut && scene
        ? createCharacterPlacementSession(seed, readCharacterPlacementContext(projectionRef.current, scene, modelBaseYaw, projectPlacementFingers),
          repository, stored, scene.characterDrawing, current)
        : null;
    };

    const hydrateSessionOnly = async (
      status: CharacterAuthoringPersistenceStatus,
      errorMessage: string | null,
    ): Promise<void> => {
      const seed = await resolveSeedDocument(projectionRef.current);
      if (!active || generation !== generationRef.current) return;
      let placement: ReturnType<typeof openPlacement>;
      try {
        placement = openPlacement(seed, false);
      } catch (error) {
        // 원본과 임시 모델 모두 표면이 맞지 않으면 빈 그림을 노출하지 않고 복원 재시도를 남긴다.
        setPersistenceStatus("error");
        setPersistenceError(error instanceof Error ? error.message : "이 컷의 헤어와 펜선을 복원하지 못했어요.");
        return;
      }
      const initial = placement?.document ?? seed;
      const fingerprint = fingerprintRef.current;
      authority.replaceDocument(lastCompatibilityFingerprint(initial) !== fingerprint
        ? { ...initial, sourceReceipts: [
          ...initial.sourceReceipts.filter((item) => item.kind !== "compatibility-projection"),
          { kind: "compatibility-projection", sourceFingerprint: fingerprint, sourceRevision: initial.revision },
        ] }
        : initial);
      synchronizedFingerprintRef.current = fingerprint;
      synchronizedProjectionRef.current = projectionRef.current;
      persistedDocumentRef.current = null;
      provisionalDocument = authority.getSnapshot().document;
      // 저장소 덮어쓰기를 막은 채(hydrationRef=null) 현재 세션에서 표정·얼굴·포즈 편집을 즉시 허용한다.
      hydrationRef.current = null;
      setHydrationOwner({ authority, repository, placement, provisional: provisionalDocument, sessionOnly: true });
      setPersistenceStatus(status);
      setPersistenceError(errorMessage);
    };

    // 연결된 컷은 원본 캐릭터에 다시 저장하므로 저장소의 복원 결과를 기다린다.
    const fallbackTimer = !linkedCut && !partial && typeof window !== "undefined"
      ? window.setTimeout(() => {
        if (!active || settled || generation !== generationRef.current) return;
        provisionalHydration = hydrateSessionOnly("ready", STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT);
      }, 2_500)
      : null;

    const clearFallbackTimer = () => {
      if (fallbackTimer !== null && typeof window !== "undefined") {
        window.clearTimeout(fallbackTimer);
      }
    };

    const reconnect = (seed: CharacterDocumentV3, stored: CharacterDocumentV3 | null) => {
      openingCut = linkedCut;
      // 부위별 갱신은 컷의 외형·표정·펜선을 먼저 복원한 뒤 선택한 부분만 입힌다.
      // 원본 수정 번호는 캡처 승인에만 쓰고 이 임시 합성본에는 저장 권한을 주지 않는다.
      const placement = openPlacement(partial ? projectionRef.current : seed, !partial && stored !== null);
      let initial = placement?.document ?? seed;
      if (part) {
        const capture = placed.current.capturePart;
        if (!placement || capture?.part !== part) throw new Error("갱신할 컷의 연결을 확인해 주세요.");
        const saved = capture.part === "outfit" ? capture.prepareOutfit(placement.document, seed) : seed;
        initial = recallCharacterAppearance({ ...placement.document, revision: seed.revision }, saved, part);
      }
      const fingerprint = fingerprintRef.current;
      authority.replaceDocument(!stored && lastCompatibilityFingerprint(initial) !== fingerprint
        ? { ...initial, sourceReceipts: [
          ...initial.sourceReceipts.filter((item) => item.kind !== "compatibility-projection"),
          { kind: "compatibility-projection", sourceFingerprint: fingerprint, sourceRevision: initial.revision },
        ] }
        : initial);
      synchronizedFingerprintRef.current = fingerprint;
      synchronizedProjectionRef.current = projectionRef.current;
      persistedDocumentRef.current = stored && !partial ? authority.getSnapshot().document : null;
      const writer = placement ?? createCharacterDocumentSave(repository, stored, initial, undefined, current);
      const owner = { authority, repository, placement, writer, sessionOnly: partial, reconnect };
      retrySaveRef.current = false;
      conflictingOwnerRef.current = null;
      setConflictingOwner(null);
      settled = true;
      hydrationRef.current = partial ? null : owner;
      setHydrationOwner(owner);
      // 저장 요청을 예약한 것과 실제로 저장된 것을 구분한다.
      setPersistenceStatus("ready");
      setPersistenceError(null);
    };

    void repository.load(projection.documentId).then(async (stored) => {
      if (!active || settled || generation !== generationRef.current) return;
      if (partial && (!stored || !linkedCut)) throw new Error("외형을 불러올 캐릭터 원본과 컷의 연결을 확인해 주세요.");
      const seed = stored ?? (await resolveSeedDocument(projectionRef.current));
      if (provisionalHydration) {
        await provisionalHydration;
        // 임시 세션에서 확정했거나 미리 보는 편집을 늦게 도착한 저장본으로 덮지 않는다.
        const current = authority.getSnapshot();
        if (current.document !== provisionalDocument || current.previewDocument) return;
      }
      if (!active || settled || generation !== generationRef.current) return;
      clearFallbackTimer();
      reconnect(seed, stored);
    }).catch(async (error: unknown) => {
      if (!active || settled || generation !== generationRef.current) return;
      settled = true;
      clearFallbackTimer();
      if (provisionalHydration) return;
      if (openingCut || partial) {
        // 저장된 원본과 맞지 않는 컷을 임시 모델로 대체하면 복구할 그림이 유실된다.
        setPersistenceStatus("error");
        setPersistenceError(error instanceof Error ? error.message : "이 컷의 헤어와 펜선을 복원하지 못했어요.");
        return;
      }
      if (isStudioLocalDatabaseOwnershipBusyError(error)) {
        await hydrateSessionOnly("ready", STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT);
        return;
      }
      // 원본을 읽지 못했을 때 기본값을 자동저장해 덮어쓰지 않되(hydrationRef=null, sessionOnly=true),
      // 프리셋 전환이나 저장소 경합으로 표정·얼굴 편집이 영구 잠기지 않도록 세션 편집을 연다.
      await hydrateSessionOnly(
        "error",
        error instanceof Error ? error.message : "캐릭터 V3 문서를 복원하지 못했어요.",
      );
    });
    return () => {
      active = false;
      clearFallbackTimer();
      // 소유권을 해제하면 이전 저장 결과가 현재 화면에 반영되지 않는다.
      hydrationRef.current = null;
    };
  }, [authority, enabled, linkedCut, partial, part, projection.documentId, repository, restoreAttempt]);

  useEffect(() => {
    if (partial || options.synchronizeProjection === false || !hydrated || snapshot.previewCommandId !== null || runtimeSyncOwners.current.size > 0) return;
    const fingerprint = fingerprintRef.current;
    if (synchronizedFingerprintRef.current === fingerprint) return;
    const current = authority.getSnapshot().document;
    const result = authority.dispatch(syncCommand(
      current, withLockedRotations(current, projectionRef.current, options.lockedPoseBones),
      fingerprint, syncSequenceRef.current++,
      synchronizedProjectionRef.current ?? undefined,
    ));
    if (result.status === "applied" || result.status === "noop") {
      synchronizedFingerprintRef.current = fingerprint;
      synchronizedProjectionRef.current = projectionRef.current;
    }
  }, [authority, hydrated, partial, sourceFingerprint, projection, snapshot.previewCommandId, options.synchronizeProjection, options.lockedPoseBones]);

  const saveDocument = useCallback(async (
    owner: NonNullable<typeof hydrationOwner>,
    document: CharacterDocumentV3,
  ): Promise<boolean> => {
    if (!owner.writer) return false;
    const generation = ++saveGenerationRef.current;
    setPersistenceStatus("saving");
    try {
      if (retrySaveRef.current) {
        await repository.retryStorage?.();
        if (generation !== saveGenerationRef.current || hydrationRef.current !== owner) return false;
      }
      await owner.writer.save(document);
      if (generation !== saveGenerationRef.current || hydrationRef.current !== owner) return false;
      retrySaveRef.current = false;
      persistedDocumentRef.current = document;
      const currentSaved = authority.getSnapshot().document === document;
      setPersistenceStatus(currentSaved ? "saved" : "ready");
      setPersistenceError(null);
      return currentSaved;
    } catch (error) {
      if (generation !== saveGenerationRef.current || hydrationRef.current !== owner) return false;
      retrySaveRef.current = true;
      if (error instanceof Error && "code" in error && error.code === "revision-conflict") {
        conflictingOwnerRef.current = owner;
        setConflictingOwner(owner);
      }
      const busyHint = studioLocalDatabaseOwnershipBusyUserMessage(error);
      setPersistenceStatus("error");
      setPersistenceError(
        busyHint ?? (error instanceof Error ? error.message : "캐릭터 V3 문서를 저장하지 못했어요. 편집 내용은 화면에 남아 있으니 다시 저장해 주세요."),
      );
      return false;
    }
  }, [authority, repository]);

  const persist = useCallback((manual = false): Promise<boolean> => {
    const owner = hydrationRef.current;
    if (owner?.authority !== authority || owner.repository !== repository || !owner.writer
      || owner === conflictingOwnerRef.current || (!manual && retrySaveRef.current)) return Promise.resolve(false);
    const document = authority.getSnapshot().document;
    const pending = pendingSave.current;
    if (pending?.owner === owner && pending.document === document) return pending.result;
    if (!manual && !pending && persistedDocumentRef.current === document) return Promise.resolve(true);
    // 컷 적용과 예약된 자동저장이 겹쳐도 먼저 요청한 쪽이 실패로 처리되지 않게 한다.
    const result = saveDocument(owner, document).finally(() => {
      if (pendingSave.current?.result === result) pendingSave.current = null;
    });
    pendingSave.current = { owner, document, result };
    return result;
  }, [authority, repository, saveDocument]);

  useEffect(() => {
    if (!hydrated || hydrationOwner?.sessionOnly || !autosave || persistedDocumentRef.current === snapshot.document) return;
    const timeout = window.setTimeout(() => {
      if (authority.getSnapshot().document === snapshot.document) void persist();
    }, 120);
    return () => window.clearTimeout(timeout);
  }, [authority, autosave, hydrated, hydrationOwner?.sessionOnly, persist, snapshot.document]);

  const openLatest = useCallback(async (expected: CharacterDocumentV3) => {
    const owner = hydrationRef.current;
    if (!owner?.reconnect || owner.authority !== authority || owner.repository !== repository
      || owner !== conflictingOwnerRef.current || !conflictingOwner || owner !== conflictingOwner) return false;
    const generation = ++saveGenerationRef.current;
    const current = () => hydrationRef.current === owner && holder.current?.authority === authority
      && generation === saveGenerationRef.current;
    const checkEdits = () => {
      const state = authority.getSnapshot();
      if (state.document !== expected || state.previewDocument) {
        throw new Error("그사이 편집 내용이 바뀌어 원본을 열지 않았어요. 현재 편집을 먼저 확인해 주세요.");
      }
    };
    try {
      checkEdits();
      setPersistenceStatus("loading");
      const latest = await repository.load(expected.documentId);
      if (!current()) return false;
      checkEdits();
      if (!latest || latest.documentId !== expected.documentId || latest.model.assetId !== expected.model.assetId) {
        throw new Error("같은 캐릭터의 최신 원본을 찾지 못했어요. 현재 편집은 남겨 두었어요.");
      }
      owner.reconnect(latest, latest);
      return true;
    } catch (cause) {
      if (current()) {
        setPersistenceStatus("error");
        setPersistenceError(cause instanceof Error ? cause.message : "현재 편집을 유지했어요. 원본을 다시 확인해 주세요.");
      }
      return false;
    }
  }, [authority, repository, conflictingOwner]);

  const importJson = useCallback(async (raw: string, sessionEdit?: CharacterAuthoringSessionEdit): Promise<boolean> => {
    const owner = hydrationRef.current;
    if (owner?.authority !== authority || owner.repository !== repository) return false;
    try {
      const document = parseCharacterDocumentV3(JSON.parse(raw));
      const current = authority.getSnapshot().document;
      if (document.documentId !== current.documentId) {
        throw new Error("현재 캐릭터와 다른 CharacterDocument V3이에요.");
      }
      const result = authority.dispatch({
        commandId: `character.restore/${syncSequenceRef.current++}`,
        label: "캐릭터 백업 복원",
        source: "user",
        expectedDocumentId: current.documentId,
        expectedRevision: current.revision,
        operations: [{ kind: "restore-document", document }],
      }, sessionEdit);
      if (result.status !== "applied" && result.status !== "noop") {
        throw new Error(result.reason ?? "캐릭터 백업을 복원하지 못했어요.");
      }
      return await persist(true);
    } catch (error) {
      if (hydrationRef.current !== owner) return false;
      setPersistenceStatus("error");
      setPersistenceError(
        error instanceof Error ? error.message : "CharacterDocument V3를 불러오지 못했어요.",
      );
      return false;
    }
  }, [authority, persist, repository]);

  const saveNow = useCallback(() => persist(true), [persist]);
  const retryRestore = useCallback(() => {
    if (partial && hydrated) return;
    // 저장 실패 후에는 원본 다시 읽기로 방금 한 편집을 버리지 않는다.
    if (hydrationRef.current?.authority === authority) {
      void saveNow();
      return;
    }
    const generation = generationRef.current;
    const current = () => holder.current?.authority === authority && generationRef.current === generation;
    const protectChanges = () => {
      const state = authority.getSnapshot();
      if (!hydrated || !hydrationOwner?.provisional
        || (state.document === hydrationOwner.provisional && !state.previewDocument)) return false;
      setPersistenceStatus("error");
      setPersistenceError("임시 편집이 남아 있어 원본을 다시 열지 않았어요. 편집 파일을 내보내 보관해 주세요.");
      return true;
    };
    if (!current() || protectChanges()) return;
    const retry = () => {
      if (current() && !protectChanges()) setRestoreAttempt(attempt => attempt + 1);
    };
    const recovery = repository.retryStorage?.();
    if (!recovery) retry();
    else void recovery.then(retry, (cause: unknown) => {
      if (!current()) return;
      setPersistenceStatus("error");
      setPersistenceError(cause instanceof Error ? cause.message : "캐릭터 저장소를 다시 열지 못했어요.");
    });
  }, [authority, partial, hydrated, hydrationOwner, repository, saveNow]);
  const setRuntimeSyncPending = useCallback((owner: string, pending: boolean) => {
    if (pending) runtimeSyncOwners.current.add(owner);
    else {
      runtimeSyncOwners.current.delete(owner);
      // 런타임 복원 결과는 새로운 사용자 편집이 아니다.
      synchronizedProjectionRef.current = projectionRef.current;
      synchronizedFingerprintRef.current = fingerprintRef.current;
    }
  }, []);
  const visiblePersistenceStatus = persistenceStatus === "saved"
    && persistedDocumentRef.current !== snapshot.document ? "ready" : persistenceStatus;

  return useMemo(() => Object.freeze({
    authority,
    snapshot,
    persistenceStatus: visiblePersistenceStatus,
    persistenceError,
    hydrated,
    dispatch: (command: CharacterAuthoringCommand) => authority.dispatch(command),
    beginPreview: (command: CharacterAuthoringCommand) => authority.beginPreview(command),
    cancelPreview: () => authority.cancelPreview(),
    commitPreview: () => authority.commitPreview(),
    undo: () => authority.undo(),
    redo: () => authority.redo(),
    exportJson: () => serializeCharacterDocumentV3(authority.getSnapshot().document),
    importJson,
    saveNow,
    openLatest: hydrated && conflictingOwner === hydrationOwner ? openLatest : undefined,
    restoreRequired: !hydrated || hydrationOwner?.sessionOnly === true,
    retryRestore,
    setRuntimeSyncPending,
  }), [
    authority,
    hydrated,
    importJson,
    saveNow,
    openLatest,
    conflictingOwner,
    hydrationOwner,
    persistenceError,
    visiblePersistenceStatus,
    retryRestore,
    setRuntimeSyncPending,
    snapshot,
  ]);
}
