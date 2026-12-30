import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { getCharacterDocumentV3Repository } from "../document/character-document-repository";
import { isStudioLocalDatabaseOwnershipBusyError, STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT } from "../../workspace/local-database-ownership";
import { isStudioLocalDatabaseCommitOutcomeUnknownError } from "../../workspace/local-database-commit-outcome";
import { linkStudioVrmCapturedScene } from "../../vrm/studio-vrm-captured-scene";
import { createStudioCharacterAsset, prepareStudioCharacterAsset, readStudioCharacterAssets, sceneUsesCharacterModel, type StudioCharacterAsset } from "./studio-character-asset-library";

import type { CharacterAuthoringAuthorityHookResult } from "../ui/use-character-authoring-authority";
import type { StudioVrmPoserInsertResult } from "../../scene-3d/studio-3d-insert-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmPoserProps } from "../../vrm/StudioVrmPoserTypes";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";

function formatCharacterAssetError(
  cause: unknown,
  bt: (ko: string, en: string) => string,
): string {
  const raw = cause instanceof Error ? cause.message : String(cause);
  if (isStudioLocalDatabaseCommitOutcomeUnknownError(cause)) {
    return bt(
      "저장 결과를 확인하지 못했어요. 같은 이름으로 다시 저장하면 기존 등록을 먼저 확인해요.",
      "Save status is unknown. Save again with the same name to check for an existing entry first.",
    );
  }
  if (isStudioLocalDatabaseOwnershipBusyError(cause)) {
    return bt(
      "다른 Studio 창에서 저장소를 사용 중이에요. 그 창을 닫고 목록을 다시 읽어 주세요.",
      "Storage is in use in another Studio window. Close that window and reload the list.",
    );
  }
  if (/worker|sqlite|opfs/iu.test(raw)) return bt(
    "보관함에 연결하지 못했어요. 목록을 다시 읽거나 저장을 다시 눌러 주세요.",
    "Could not connect to your library. Reload the list or press Save again.",
  );
  return raw;
}

async function retryLibraryOpen(current: () => boolean) {
  const runtime = await import("../../workspace/local-database-runtime");
  if (current()) await runtime.retryFailedStudioLocalDatabaseOpen();
}

export function useStudioCharacterAssets(h: StudioVrmPoserHost, authoring: CharacterAuthoringAuthorityHookResult,
  activeId: string | undefined, select: (asset: StudioCharacterAsset, action?: "save-as") => void, open: boolean) {
  const bt = useBilingual("StudioCharacterAssets");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  // 계정 전환 직후 첫 렌더에서도 이전 계정의 이름이나 썸네일을 자식에게 전달하지 않는다.
  const [catalog, setCatalog] = useState<{
    userId: string | null; authGeneration: number; entries: readonly StudioCharacterAsset[];
  } | null>(null);
  const entries = open && catalog && catalog.userId === userId && catalog.authGeneration === authGeneration
    ? catalog.entries : [];
  const setEntries = useCallback((items: readonly StudioCharacterAsset[]) => {
    setCatalog({ userId, authGeneration, entries: items });
  }, [userId, authGeneration]);
  const scope = useMemo(() => ({ open, userId, authGeneration, activeId, scene: h.initialScene,
    modelId: h.activeModelId, authority: authoring.authority }),
  [open, userId, authGeneration, activeId, h.initialScene, h.activeModelId, authoring.authority]);
  const owner = useRef<typeof scope | null>(null);
  const current = useCallback(() => {
    const live = useApp.getState();
    return scope.open && owner.current === scope && scope.userId === live.userId && scope.authGeneration === live.authGeneration;
  }, [scope]);
  const attempt = useRef<ReturnType<typeof prepareStudioCharacterAsset> | null>(null);
  const pending = useRef(false);
  const listVersion = useRef(0);
  const bound = useRef<StudioCharacterAsset | null>(null);
  // 소품은 컷의 장착 정보다. 같은 모델을 다시 설치하지 않고 원고만 바꿀 때도 인물별로 분리한다.
  const attachments = useRef(new Map<string, Pick<StudioVrmPoserHost, "vrmPropItems" | "selectedVrmPropUid">>());
  useLayoutEffect(() => { attachments.current.clear(); }, [open, h.vrm, h.initialScene, userId, authGeneration]);
  useLayoutEffect(() => {
    if (open && activeId && authoring.hydrated) {
      attachments.current.set(activeId, { vrmPropItems: h.vrmPropItems, selectedVrmPropUid: h.selectedVrmPropUid });
    }
  }, [open, activeId, authoring.hydrated, h.vrmPropItems, h.selectedVrmPropUid, h.vrm, h.initialScene, userId, authGeneration]);
  const library: readonly VrmLibraryEntry[] = h.libraryEntries ?? [];
  const model = library.find(entry => entry.id === h.activeModelId);

  useLayoutEffect(() => {
    owner.current = scope;
    ++listVersion.current;
    bound.current = null;
    pending.current = false;
    attempt.current = null;
    setBusy(false);
    setError(null);
    return () => { owner.current = null; };
  }, [scope]);
  useLayoutEffect(() => { setCatalog(null); }, [open, userId, authGeneration]);

  const readList = useCallback(async (retry: boolean) => {
    if (!current() || pending.current) return;
    const version = ++listVersion.current;
    const latest = () => current() && version === listVersion.current;
    try {
      if (retry) await retryLibraryOpen(latest);
      if (!latest()) return;
      const items = await readStudioCharacterAssets();
      if (latest()) { setEntries(items); setError(null); }
    } catch (cause) {
      if (latest()) setError(formatCharacterAssetError(cause, bt));
    }
  }, [bt, current, setEntries]);
  useEffect(() => { void readList(false); }, [readList]);

  async function saveAs(name: string) {
    if (!current() || !authoring.hydrated || !model || pending.current || authoring.authority.getSnapshot().previewDocument) return null;
    const source = authoring.authority.getSnapshot().document;
    if (source.model.assetId !== model.id) return null;
    const sameSource = () => current() && authoring.authority.getSnapshot().document === source
      && !authoring.authority.getSnapshot().previewDocument;
    ++listVersion.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const previous = attempt.current;
      if (previous || error) await retryLibraryOpen(sameSource);
      if (!sameSource()) return null;
      const request = previous?.source === source && previous.name === name
        ? previous : prepareStudioCharacterAsset(source, name);
      attempt.current = request;
      const result = await createStudioCharacterAsset(source, name, undefined, request, sameSource);
      if (!sameSource()) return null;
      attempt.current = null;
      setEntries(result.entries);
      bound.current = result.asset;
      select(result.asset, "save-as");
      return result.asset;
    } catch (cause) {
      if (sameSource()) setError(formatCharacterAssetError(cause, bt));
      return null;
    } finally {
      if (current()) { pending.current = false; setBusy(false); }
    }
  }

  async function openAsset(asset: StudioCharacterAsset) {
    if (!current() || pending.current || !authoring.hydrated || !entries.includes(asset)) return false;
    const target = library.find(entry => entry.id === asset.modelId);
    if (!target) {
      setError(bt("이 캐릭터의 원본 모델을 이 기기에서 찾지 못했어요.", "This character's source model is unavailable on this device."));
      return false;
    }
    ++listVersion.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      if (error) await retryLibraryOpen(current);
      if (!current() || !await authoring.saveNow() || !current()) return false;
      const document = await getCharacterDocumentV3Repository().load(asset.documentId);
      if (!current()) return false;
      if (!document || document.model.assetId !== target.id) throw new Error(bt("저장한 캐릭터 문서를 확인할 수 없어요.", "The saved character document could not be verified."));
      if (target.id !== model?.id) h.loadModelFromLibraryEntry(target);
      else if (asset.documentId !== activeId) {
        const prior = attachments.current.get(asset.documentId);
        h.resetFullStateHistory();
        h.setVrmPropItems(prior?.vrmPropItems ?? []);
        h.setSelectedVrmPropUid(prior?.selectedVrmPropUid ?? null);
      }
      select(asset);
      return true;
    } catch (cause) {
      if (current()) setError(formatCharacterAssetError(cause, bt));
      return false;
    } finally {
      if (current()) { pending.current = false; setBusy(false); }
    }
  }

  async function insert(result: StudioVrmPoserInsertResult, place: StudioVrmPoserProps["onInsert"]) {
    if (!current() || !authoring.hydrated || !model || pending.current || !sceneUsesCharacterModel(result.scene.model, model)) return false;
    let documentId = activeId ?? bound.current?.documentId;
    if (documentId) {
      if (authoring.authority.getSnapshot().document.documentId !== documentId) return false;
      const saved = await authoring.saveNow();
      if (!current()) return false;
      if (!saved) {
        if (authoring.persistenceError === STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT) {
          throw new Error(bt("캐릭터 원본을 저장하지 못해 컷에 적용하지 않았어요. 로컬 저장소가 준비된 뒤 다시 시도해 주세요.",
            "The character could not be saved. Try updating the cut again when local storage is ready."));
        }
        return false;
      }
    } else {
      const created = await saveAs(model.name);
      if (!created || !current()) return false;
      documentId = created.documentId;
    }
    const scene = linkStudioVrmCapturedScene(result.scene, documentId);
    return scene ? place({ ...result, scene }) : false;
  }

  const reload = useCallback(() => { void readList(true); }, [readList]);
  return { entries, activeId, error, busy, reload, create: async (name: string) => Boolean(await saveAs(name)), select: openAsset, insert };
}
