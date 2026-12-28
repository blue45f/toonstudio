import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { getCharacterDocumentV3Repository } from "../document/character-document-repository";
import { STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT } from "../../workspace/local-database-ownership";
import { linkStudioVrmCapturedScene } from "../../vrm/studio-vrm-captured-scene";
import { createStudioCharacterAsset, readStudioCharacterAssets, sceneUsesCharacterModel, type StudioCharacterAsset } from "./studio-character-asset-library";

import type { CharacterAuthoringAuthorityHookResult } from "../ui/use-character-authoring-authority";
import type { StudioVrmPoserInsertResult } from "../../scene-3d/studio-3d-insert-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmPoserProps } from "../../vrm/StudioVrmPoserTypes";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function formatCharacterAssetError(
  cause: unknown,
  bt: (ko: string, en: string) => string,
): string {
  const raw = cause instanceof Error ? cause.message : String(cause);
  if (/DedicatedWorker|ownership lock|sqlite unavailable|opfs/iu.test(raw)) {
    return bt(
      "다른 창에서 저장소를 사용 중이라 이번 세션에서 임시로 작업해요.",
      "Local storage is active in another window, so this session works temporarily.",
    );
  }
  return raw;
}

export function useStudioCharacterAssets(h: StudioVrmPoserHost, authoring: CharacterAuthoringAuthorityHookResult,
  activeId: string | undefined, select: (asset: StudioCharacterAsset, action?: "save-as") => void, open: boolean) {
  const bt = useBilingual("StudioCharacterAssets");
  const [entries, setEntries] = useState<readonly StudioCharacterAsset[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const owner = useRef<typeof authoring.authority | null>(null);
  const pending = useRef(false);
  const listVersion = useRef(0);
  const bound = useRef<StudioCharacterAsset | null>(null);
  // 소품은 컷의 장착 정보다. 같은 모델을 다시 설치하지 않고 원고만 바꿀 때도 인물별로 분리한다.
  const attachments = useRef(new Map<string, Pick<StudioVrmPoserHost, "vrmPropItems" | "selectedVrmPropUid">>());
  useLayoutEffect(() => { attachments.current.clear(); }, [open, h.vrm, h.initialScene]);
  useLayoutEffect(() => {
    if (open && activeId && authoring.hydrated) {
      attachments.current.set(activeId, { vrmPropItems: h.vrmPropItems, selectedVrmPropUid: h.selectedVrmPropUid });
    }
  }, [open, activeId, authoring.hydrated, h.vrmPropItems, h.selectedVrmPropUid, h.vrm, h.initialScene]);
  const library: readonly VrmLibraryEntry[] = h.libraryEntries ?? [];
  const model = library.find(entry => entry.id === h.activeModelId);

  useLayoutEffect(() => {
    owner.current = authoring.authority;
    bound.current = null;
    return () => { owner.current = null; };
  }, [authoring.authority]);

  useEffect(() => {
    if (!open) return;
    let subscribed = true;
    const version = listVersion.current;
    void readStudioCharacterAssets().then(items => {
      if (subscribed && listVersion.current === version) { setEntries(items); setError(null); }
    }, (cause: unknown) => {
      if (subscribed && listVersion.current === version) {
        const message = cause instanceof Error ? cause.message : String(cause);
        // OPFS ownership lock / worker unavailability falls back cleanly without scary red alert dumps
        if (/DedicatedWorker|ownership lock|sqlite unavailable/iu.test(message)) {
          setEntries([]);
          setError(null);
          return;
        }
        setError(formatCharacterAssetError(cause, bt));
      }
    });
    return () => { subscribed = false; };
  }, [bt, open, retry]);

  async function saveAs(name: string) {
    if (!authoring.hydrated || !model || pending.current || authoring.authority.getSnapshot().previewDocument) return null;
    const source = authoring.authority.getSnapshot().document;
    if (source.model.assetId !== model.id) return null;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await createStudioCharacterAsset(source, name);
      if (owner.current !== authoring.authority) return null;
      ++listVersion.current;
      setEntries(result.entries);
      bound.current = result.asset;
      select(result.asset, "save-as");
      return result.asset;
    } catch (cause) {
      if (owner.current === authoring.authority) setError(formatCharacterAssetError(cause, bt));
      return null;
    } finally {
      pending.current = false;
      if (owner.current) setBusy(false);
    }
  }

  async function openAsset(asset: StudioCharacterAsset) {
    if (pending.current || !authoring.hydrated) return false;
    const target = library.find(entry => entry.id === asset.modelId);
    if (!target) {
      setError(bt("이 캐릭터의 원본 모델을 이 기기에서 찾지 못했어요.", "This character's source model is unavailable on this device."));
      return false;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!await authoring.saveNow() || owner.current !== authoring.authority) return false;
      const document = await getCharacterDocumentV3Repository().load(asset.documentId);
      if (!document || document.model.assetId !== target.id) throw new Error(bt("저장한 캐릭터 문서를 확인할 수 없어요.", "The saved character document could not be verified."));
      if (owner.current !== authoring.authority) return false;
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
      if (owner.current === authoring.authority) setError(formatCharacterAssetError(cause, bt));
      return false;
    } finally {
      pending.current = false;
      if (owner.current) setBusy(false);
    }
  }

  async function insert(result: StudioVrmPoserInsertResult, place: StudioVrmPoserProps["onInsert"]) {
    if (!authoring.hydrated || !model || pending.current || !sceneUsesCharacterModel(result.scene.model, model)) return false;
    let documentId = activeId ?? bound.current?.documentId;
    if (documentId) {
      if (authoring.authority.getSnapshot().document.documentId !== documentId) return false;
      const saved = await authoring.saveNow();
      if (owner.current !== authoring.authority) return false;
      if (!saved) {
        if (authoring.persistenceError === STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT) {
          throw new Error(bt("캐릭터 원본을 저장하지 못해 컷에 적용하지 않았어요. 로컬 저장소가 준비된 뒤 다시 시도해 주세요.",
            "The character could not be saved. Try updating the cut again when local storage is ready."));
        }
        return false;
      }
    } else {
      const created = await saveAs(model.name);
      if (!created) return false;
      documentId = created.documentId;
    }
    const scene = linkStudioVrmCapturedScene(result.scene, documentId);
    return scene ? place({ ...result, scene }) : false;
  }

  const reload = useCallback(() => setRetry(value => value + 1), []);
  return { entries, activeId, error, busy, reload, create: async (name: string) => Boolean(await saveAs(name)), select: openAsset, insert };
}
