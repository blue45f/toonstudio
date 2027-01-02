/**
 * 패널 문서를 서버 저장에 연결하는 동기화 훅.
 *
 * - 열 때 서버 문서를 읽는다. 서버가 비어 있으면 기기 문서를 올리고,
 *   기기가 비어 있으면 서버 문서를 적용한다. 둘 다 있고 다르면 충돌로
 *   멈춰 보관할 버전을 고르게 한다. 조용히 덮지 않는다.
 * - 편집은 잠시 모아 기준 리비전과 함께 저장한다. 다른 화면이 먼저
 *   저장했으면 409 최신본을 받아 같은 충돌 선택으로 넘긴다.
 * - 권한이 없거나 로그인하지 않았으면 기기 문서만으로 계속 작업한다.
 */
import { isEmptyStudioStoryContiDocument, studioStoryContiCompareJson } from "@toonstudio/contracts/studio-story-conti-persistence";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  StudioProjectPersistenceError,
  createStudioProjectPersistenceClient,
  type StudioProjectDocumentKind,
  type StudioProjectDocuments,
  type StudioProjectPersistenceClient,
  type StudioProjectPermissions,
  type StudioProjectRole,
} from "./studio-project-persistence-client";

export type StudioProjectDocumentSyncStatus =
  | "loading"
  | "synced"
  | "saving"
  | "conflict"
  | "local-only"
  | "error";

export interface StudioProjectDocumentConflict<
  Kind extends StudioProjectDocumentKind,
> {
  readonly mine: StudioProjectDocuments[Kind];
  readonly server: StudioProjectDocuments[Kind];
  readonly serverRevision: number;
  readonly serverUpdatedAt: string | null;
}

export interface StudioProjectDocumentSync<
  Kind extends StudioProjectDocumentKind,
> {
  readonly status: StudioProjectDocumentSyncStatus;
  readonly role: StudioProjectRole | null;
  readonly permissions: StudioProjectPermissions | null;
  readonly canWrite: boolean;
  readonly conflict: StudioProjectDocumentConflict<Kind> | null;
  readonly resolveConflict: (choice: "mine" | "server") => void;
  readonly retry: () => void;
}

export const STUDIO_PROJECT_DOCUMENT_LABELS: Readonly<
  Record<StudioProjectDocumentKind, string>
> = {
  "story-structure-map": "구조 지도",
  "scene-cards": "장면 카드",
  "story-stage-pipeline": "단계 파이프라인",
  "candidate-decisions": "후보 결정",
  "identity-anchor-bible": "정체성 앵커",
  "story-conti": "기획 콘티",
};

export function isEmptyStudioProjectDocument(
  kind: StudioProjectDocumentKind,
  document: StudioProjectDocuments[StudioProjectDocumentKind],
): boolean {
  switch (kind) {
    case "story-structure-map": {
      const map = document as StudioProjectDocuments["story-structure-map"];
      // 작품 노드 하나만 있는 지도는 아직 쓴 내용이 없다.
      return (
        map.nodes.length === 0 ||
        (map.nodes.length === 1 &&
          map.relations.length === 0 &&
          !map.nodes[0]?.memo.trim())
      );
    }
    case "scene-cards":
      return (document as StudioProjectDocuments["scene-cards"]).cards.length === 0;
    case "story-stage-pipeline":
      return Object.values(
        (document as StudioProjectDocuments["story-stage-pipeline"]).stages,
      ).every((stage) => stage.status === "empty");
    case "candidate-decisions":
      return (
        (document as StudioProjectDocuments["candidate-decisions"]).groups
          .length === 0
      );
    case "identity-anchor-bible":
      return (
        (document as StudioProjectDocuments["identity-anchor-bible"]).anchors
          .length === 0
      );
    case "story-conti": {
      const conti = document as StudioProjectDocuments["story-conti"];
      return isEmptyStudioStoryContiDocument(conti);
    }
  }
}

/**
 * 비교용 직렬화. 콘티는 기기 저장 때마다 updatedAtIso가 새로 찍혀
 * 내용 비교에서 빼야 같은 문서가 충돌로 보이지 않는다.
 */
export function studioProjectDocumentCompareJson(
  kind: StudioProjectDocumentKind,
  document: StudioProjectDocuments[StudioProjectDocumentKind],
): string {
  if (kind !== "story-conti") return JSON.stringify(document);
  return studioStoryContiCompareJson(document as StudioProjectDocuments["story-conti"]);
}

export function summarizeStudioProjectDocument(
  kind: StudioProjectDocumentKind,
  document: StudioProjectDocuments[StudioProjectDocumentKind],
): string {
  switch (kind) {
    case "story-structure-map": {
      const map = document as StudioProjectDocuments["story-structure-map"];
      const scenes = map.nodes.filter((node) => node.kind === "scene").length;
      return `노드 ${map.nodes.length}개 · 장면 ${scenes}개 · 연결 ${map.relations.length}개`;
    }
    case "scene-cards": {
      const cards = (document as StudioProjectDocuments["scene-cards"]).cards;
      const filled = cards.filter(
        (card) => card.goal.trim() || card.conflict.trim() || card.turn.trim(),
      ).length;
      return `장면 카드 ${cards.length}장 · 내용 쓴 카드 ${filled}장`;
    }
    case "story-stage-pipeline": {
      const stages = Object.values(
        (document as StudioProjectDocuments["story-stage-pipeline"]).stages,
      );
      const approved = stages.filter((stage) => stage.status === "approved").length;
      const written = stages.filter((stage) => stage.text.trim()).length;
      return `본문 쓴 단계 ${written}개 · 승인 ${approved}개`;
    }
    case "candidate-decisions": {
      const groups = (document as StudioProjectDocuments["candidate-decisions"])
        .groups;
      const decisions = groups.reduce(
        (sum, group) => sum + Object.keys(group.decisions).length,
        0,
      );
      return `후보 묶음 ${groups.length}개 · 결정 ${decisions}개`;
    }
    case "identity-anchor-bible": {
      const anchors = (
        document as StudioProjectDocuments["identity-anchor-bible"]
      ).anchors;
      return `캐릭터 앵커 ${anchors.length}개${anchors[0] ? ` · ${anchors.map((anchor) => anchor.name).slice(0, 3).join(", ")}` : ""}`;
    }
    case "story-conti": {
      const conti = document as StudioProjectDocuments["story-conti"];
      return `컷 ${conti.cuts.length}개 · 자산 ${conti.assets.length}개 · 원고 ${conti.rawScript.length}자`;
    }
  }
}

function canWriteDocument(
  kind: StudioProjectDocumentKind,
  permissions: StudioProjectPermissions | null,
): boolean {
  if (!permissions) return false;
  if (permissions.writeDocuments) return true;
  // 검토·게스트는 단계 파이프라인 결정 저장만 서버가 허용한다.
  return kind === "story-stage-pipeline" && permissions.decideReview;
}

export function useStudioProjectDocumentSync<
  Kind extends StudioProjectDocumentKind,
>(input: {
  readonly kind: Kind;
  readonly ownerId?: string | null;
  readonly projectId: string;
  readonly document: StudioProjectDocuments[Kind];
  readonly onRemoteDocument: (document: StudioProjectDocuments[Kind]) => void | boolean;
  readonly client?: StudioProjectPersistenceClient | null;
}): StudioProjectDocumentSync<Kind> {
  const { kind, ownerId, projectId } = input;
  const client = useMemo(
    () =>
      input.client !== undefined
        ? input.client
        : ownerId
          ? createStudioProjectPersistenceClient({ ownerId, projectId })
          : null,
    [input.client, ownerId, projectId],
  );
  const [status, setStatus] =
    useState<StudioProjectDocumentSyncStatus>("loading");
  const [role, setRole] = useState<StudioProjectRole | null>(null);
  const [permissions, setPermissions] =
    useState<StudioProjectPermissions | null>(null);
  const [conflict, setConflict] =
    useState<StudioProjectDocumentConflict<Kind> | null>(null);
  const [loadTick, setLoadTick] = useState(0);

  const documentRef = useRef(input.document);
  documentRef.current = input.document;
  const onRemoteRef = useRef(input.onRemoteDocument);
  onRemoteRef.current = input.onRemoteDocument;
  const revisionRef = useRef<number | null>(null);
  const syncedJsonRef = useRef<string | null>(null);
  const permissionsRef = useRef<StudioProjectPermissions | null>(null);
  const conflictRef = useRef<StudioProjectDocumentConflict<Kind> | null>(null);
  conflictRef.current = conflict;
  const savingRef = useRef(false);

  const saveNow = useCallback(
    async (document: StudioProjectDocuments[Kind], baseRevision: number) => {
      if (!client || savingRef.current) return;
      savingRef.current = true;
      setStatus("saving");
      try {
        const saved = await client.save(kind, baseRevision, document);
        revisionRef.current = saved.revision;
        syncedJsonRef.current = studioProjectDocumentCompareJson(kind, document);
        setRole(saved.role);
        setPermissions(saved.permissions);
        permissionsRef.current = saved.permissions;
        setStatus("synced");
      } catch (error) {
        if (
          error instanceof StudioProjectPersistenceError &&
          error.kind === "conflict" &&
          error.latest
        ) {
          const latest = error.latest as typeof error.latest & {
            document: StudioProjectDocuments[Kind];
          };
          setConflict({
            mine: document,
            server: latest.document,
            serverRevision: latest.revision,
            serverUpdatedAt: latest.updatedAt,
          });
          setStatus("conflict");
        } else if (
          error instanceof StudioProjectPersistenceError &&
          error.kind === "auth"
        ) {
          setStatus("local-only");
        } else {
          setStatus("error");
        }
      } finally {
        savingRef.current = false;
      }
    },
    [client, kind],
  );

  useEffect(() => {
    revisionRef.current = null;
    syncedJsonRef.current = null;
    setConflict(null);
    if (!client) {
      setStatus("local-only");
      return;
    }
    let alive = true;
    setStatus("loading");
    void client
      .load(kind)
      .then(async (snapshot) => {
        if (!alive) return;
        setRole(snapshot.role);
        setPermissions(snapshot.permissions);
        permissionsRef.current = snapshot.permissions;
        revisionRef.current = snapshot.revision;
        const local = documentRef.current;
        const localJson = studioProjectDocumentCompareJson(kind, local);
        const serverJson = studioProjectDocumentCompareJson(
          kind,
          snapshot.document,
        );
        if (snapshot.revision === 0) {
          syncedJsonRef.current = serverJson;
          if (
            !isEmptyStudioProjectDocument(kind, local) &&
            canWriteDocument(kind, snapshot.permissions)
          ) {
            await saveNow(local, 0);
          } else {
            syncedJsonRef.current = localJson;
            setStatus("synced");
          }
          return;
        }
        if (localJson === serverJson || isEmptyStudioProjectDocument(kind, local)) {
          if (localJson !== serverJson && onRemoteRef.current(snapshot.document) === false) {
            revisionRef.current = null;
            syncedJsonRef.current = null;
            setStatus("error");
            return;
          }
          syncedJsonRef.current = serverJson;
          setStatus("synced");
          return;
        }
        setConflict({
          mine: local,
          server: snapshot.document,
          serverRevision: snapshot.revision,
          serverUpdatedAt: snapshot.updatedAt,
        });
        setStatus("conflict");
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setStatus(
          error instanceof StudioProjectPersistenceError &&
            error.kind === "auth"
            ? "local-only"
            : "error",
        );
      });
    return () => {
      alive = false;
    };
  }, [client, kind, loadTick, saveNow]);

  const documentJson = studioProjectDocumentCompareJson(kind, input.document);
  useEffect(() => {
    if (
      !client ||
      revisionRef.current === null ||
      conflictRef.current ||
      documentJson === syncedJsonRef.current ||
      !canWriteDocument(kind, permissionsRef.current)
    ) {
      return;
    }
    const timer = setTimeout(() => {
      if (revisionRef.current !== null && !conflictRef.current) {
        void saveNow(documentRef.current, revisionRef.current);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [client, documentJson, kind, saveNow]);

  const resolveConflict = useCallback(
    (choice: "mine" | "server") => {
      const current = conflictRef.current;
      if (!current) return;
      if (choice === "server") {
        if (onRemoteRef.current(current.server) === false) return;
        revisionRef.current = current.serverRevision;
        syncedJsonRef.current = studioProjectDocumentCompareJson(kind, current.server);
        setConflict(null);
        setStatus("synced");
        return;
      }
      setConflict(null);
      void saveNow(current.mine, current.serverRevision);
    },
    [kind, saveNow],
  );

  return {
    status,
    role,
    permissions,
    canWrite: canWriteDocument(kind, permissions),
    conflict,
    resolveConflict,
    retry: () => setLoadTick((tick) => tick + 1),
  };
}
