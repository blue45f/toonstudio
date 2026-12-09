// 캐릭터 캐논의 계정별 로컬 복구·서버 동기화 React 바인딩.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useApp } from "@/shared/lib/store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  buildCharacterCanonSheet, canonPanelUsageForCharacter, characterCanonSheetById,
  emptyCharacterCanonDocument, recordCanonPanelUsage, removeCharacterCanonSheet,
  touchCharacterCanonSheet, upsertCharacterCanonSheet, validateCanonSheetDraft,
  type CanonPanelUsage, type CanonSheetDraft, type CanonStorage, type CharacterCanonDocument,
} from "./studio-character-canon";
import { browserCharacterCanonLocalStore } from "./studio-character-canon-local-store";
import { createCharacterCanonTransport } from "./studio-character-canon-sync-client";
import {
  CharacterCanonSyncSession, initialCharacterCanonSyncState, type CharacterCanonSyncState,
} from "./studio-character-canon-sync";

export function loadCanonPanelThumbnail(
  storage: Pick<CanonStorage, "getItem">,
  sessionId: string,
  panelIndex: number,
): string | null {
  if (!sessionId) return null;
  try {
    const raw = storage.getItem(
      `toonspectrum:studio-ai-comic-director:${sessionId}`,
    );
    if (!raw) return null;
    const document = JSON.parse(raw) as {
      readonly scenes?: readonly { readonly imageDataUrl?: unknown }[];
    };
    const scene = document.scenes?.[panelIndex];
    return typeof scene?.imageDataUrl === "string" && scene.imageDataUrl
      ? scene.imageDataUrl
      : null;
  } catch {
    return null;
  }
}

export function useStudioCharacterCanon() {
  const bt = useBilingual("canon.sync");
  const userId = useApp((state) => state.userId);
  const generation = useApp((state) => state.authGeneration);
  const sessionToken = useApp((state) => state.sessionToken);
  const scope = useMemo(() => ({ userId, generation, sessionToken }), [userId, generation, sessionToken]);
  const [view, setView] = useState<{ scope: typeof scope; state: CharacterCanonSyncState }>(() => ({
    scope, state: initialCharacterCanonSyncState(userId),
  }));
  const active = useRef<{ scope: typeof scope; session: CharacterCanonSyncSession } | null>(null);
  const scopeIsCurrent = useCallback(() => {
    const current = useApp.getState();
    return current.userId === scope.userId && current.authGeneration === scope.generation
      && current.sessionToken === scope.sessionToken;
  }, [scope]);

  useEffect(() => {
    const session = new CharacterCanonSyncSession({
      ownerId: scope.userId,
      localStore: browserCharacterCanonLocalStore,
      transport: scope.userId === null ? null : createCharacterCanonTransport(scope.userId),
      isCurrent: scopeIsCurrent,
      onChange: (state) => setView({ scope, state }),
    });
    active.current = { scope, session };
    void session.initialize();
    return () => {
      session.dispose();
      if (active.current?.session === session) active.current = null;
    };
  }, [scope, scopeIsCurrent]);

  // effect보다 먼저 렌더되더라도 이전 계정의 시트·초안을 한 프레임도 노출하지 않는다.
  const state = view.scope === scope ? view.state : initialCharacterCanonSyncState(userId);
  const currentSession = useCallback(() => (
    active.current?.scope === scope && scopeIsCurrent() ? active.current.session : null
  ), [scope, scopeIsCurrent]);

  const saveSheet = useCallback((draft: CanonSheetDraft, editingId?: string | null) => {
    const session = currentSession();
    if (!session) return { ok: false as const, errors: [bt("자료실 계정이 바뀌었어요. 다시 열어 주세요.", "The library account changed. Please reopen it.")] };
    const errors = validateCanonSheetDraft(draft);
    if (errors.length > 0) return { ok: false as const, errors };
    const document = session.getState().document;
    const existing = editingId ? characterCanonSheetById(document, editingId) : null;
    const saved = existing ? touchCharacterCanonSheet(existing, draft) : buildCharacterCanonSheet(draft);
    session.replaceDocument(upsertCharacterCanonSheet(document, saved));
    return { ok: true as const, sheet: saved };
  }, [bt, currentSession]);

  const deleteSheet = useCallback((sheetId: string) => {
    const session = currentSession();
    if (session) session.replaceDocument(removeCharacterCanonSheet(session.getState().document, sheetId));
  }, [currentSession]);

  const recordUsage = useCallback((record: Omit<CanonPanelUsage, "id" | "injectedAt"> & { readonly injectedAt?: string }) => {
    const session = currentSession();
    if (session) session.replaceDocument(recordCanonPanelUsage(session.getState().document, {
      ...record, injectedAt: record.injectedAt ?? new Date().toISOString(),
    }));
  }, [currentSession]);

  return {
    sheets: state.document.sheets,
    usageCount: state.document.usage.length,
    hydrated: state.hydrated,
    isGuest: userId === null,
    ownerKey: `${userId ?? "guest"}:${generation}`,
    syncState: state,
    retrySync: useCallback(async () => { await currentSession()?.retry(); }, [currentSession]),
    resolveSyncConflict: useCallback((choice: "server" | "local") => currentSession()?.resolveConflict(choice), [currentSession]),
    importDeviceSheets: useCallback(() => currentSession()?.importDeviceSheets(), [currentSession]),
    saveSheet, deleteSheet, recordUsage,
    usageForCharacter: useCallback((characterId: string) => canonPanelUsageForCharacter(state.document, characterId), [state.document]),
    sheetById: useCallback((sheetId: string) => characterCanonSheetById(state.document, sheetId), [state.document]),
    replaceDocument: useCallback((next: CharacterCanonDocument) => currentSession()?.replaceDocument(next), [currentSession]),
    empty: emptyCharacterCanonDocument(),
  };
}
