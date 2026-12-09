import {
  CANON_DOCUMENT_MAX_BYTES, CANON_REFERENCE_MAX_CHARS, CharacterCanonDocumentSchema,
  type CharacterCanonSnapshot,
} from "@toonstudio/contracts/studio-character-canon";

import {
  buildCharacterCanonSheet, mergeCharacterCanonDocuments,
  type CharacterCanonDocument, type CharacterCanonSheet,
} from "./studio-character-canon";
import {
  emptyCanonLocalSnapshot, queueCharacterCanonLocalOperation, type CanonLocalSnapshot, type CharacterCanonLocalStore,
} from "./studio-character-canon-local-store";
import { CanonSyncError, type CharacterCanonTransport } from "./studio-character-canon-sync-client";

export type CanonSyncStatus = "loading" | "local" | "pending" | "saving" | "synced" | "error" | "conflict";
export type CanonSyncIssue = "network" | "auth" | "invalid" | "temporary_reference" | "size" | null;

export interface CharacterCanonSyncState extends CanonLocalSnapshot {
  readonly hydrated: boolean;
  readonly status: CanonSyncStatus;
  readonly issue: CanonSyncIssue;
  readonly localError: boolean;
  readonly conflict: CharacterCanonSnapshot | null;
  readonly deviceSheets: readonly CharacterCanonSheet[];
}

export function initialCharacterCanonSyncState(ownerId: string | null): CharacterCanonSyncState {
  return {
    ...emptyCanonLocalSnapshot(ownerId), hydrated: false, status: "loading", issue: null,
    localError: false, conflict: null, deviceSheets: [],
  };
}

function documentIssue(document: CharacterCanonDocument): CanonSyncIssue {
  if (document.sheets.some((sheet) => sheet.referenceImage?.startsWith("blob:"))) return "temporary_reference";
  if (document.sheets.some((sheet) => (sheet.referenceImage?.length ?? 0) > CANON_REFERENCE_MAX_CHARS)
    || new TextEncoder().encode(JSON.stringify(document)).byteLength > CANON_DOCUMENT_MAX_BYTES) return "size";
  return CharacterCanonDocumentSchema.safeParse(document).success ? null : "invalid";
}

/**
 * 한 인증 세대에만 속한 자료실 저장 세션. 계정 전환은 새 인스턴스를 만든다.
 * 로컬 초안과 마지막 서버 revision을 따로 보관해 실패·충돌 때 문서를 덮지 않는다.
 */
export class CharacterCanonSyncSession {
  private state: CharacterCanonSyncState;
  private readonly abort = new AbortController();
  private disposed = false;
  private busy = false;
  private serverReady = false;
  private mutation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private localQueue: Promise<void> = Promise.resolve();
  private localSequence = 0;

  constructor(private readonly options: {
    readonly ownerId: string | null;
    readonly localStore: CharacterCanonLocalStore;
    readonly transport: CharacterCanonTransport | null;
    readonly isCurrent: () => boolean;
    readonly onChange: (state: CharacterCanonSyncState) => void;
  }) {
    this.state = initialCharacterCanonSyncState(options.ownerId);
  }

  getState(): CharacterCanonSyncState { return this.state; }
  private live(): boolean { return !this.disposed && this.options.isCurrent(); }

  private update(patch: Partial<CharacterCanonSyncState>): void {
    if (!this.live()) return;
    this.state = { ...this.state, ...patch };
    this.options.onChange(this.state);
  }

  private persist(): Promise<void> {
    if (!this.state.hydrated) return this.localQueue;
    const { ownerId, document, baseRevision, dirty, deviceImportCompleted } = this.state;
    const snapshot: CanonLocalSnapshot = { ownerId, document, baseRevision, dirty, deviceImportCompleted };
    const sequence = ++this.localSequence;
    // 세션별 then 체인에서 나중에 등록하면 A→B→A 뒤 새 A 저장을 덮을 수 있다.
    this.localQueue = queueCharacterCanonLocalOperation(this.options.localStore, ownerId,
      () => this.writeLocal(snapshot, sequence));
    return this.localQueue;
  }

  private async writeLocal(snapshot: CanonLocalSnapshot, sequence: number): Promise<void> {
    let written: boolean;
    try { written = await this.options.localStore.write(snapshot); } catch { written = false; }
    if (sequence === this.localSequence) this.update({ localError: !written });
  }

  private async hydrateLocal(): Promise<void> {
    let loaded = emptyCanonLocalSnapshot(this.options.ownerId);
    let localError = false;
    try { loaded = await this.options.localStore.read(this.options.ownerId); } catch { localError = true; }
    const edited = this.mutation > 0;
    const snapshot = {
      ...loaded,
      document: edited ? mergeCharacterCanonDocuments(loaded.document, this.state.document) : loaded.document,
      dirty: edited || loaded.dirty,
    };
    this.update({
      ...snapshot,
      hydrated: true, localError, status: this.options.ownerId === null ? "local" : "loading",
    });
    // 복원 전 입력도 계정 전환 뒤 유실하지 않는다. 다음 같은 계정 읽기보다 먼저 저장한다.
    if (edited) await this.writeLocal(snapshot, ++this.localSequence);
  }

  async initialize(): Promise<void> {
    await queueCharacterCanonLocalOperation(this.options.localStore, this.options.ownerId, () => this.hydrateLocal());
    if (!this.live()) return;
    if (this.options.ownerId === null) return;
    // 전역 기기 자료는 가져오기 후보로만 읽으며 계정 문서에 자동 병합하지 않는다.
    void queueCharacterCanonLocalOperation(this.options.localStore, null, () => this.options.localStore.read(null)).then((device) => {
      this.update({ deviceSheets: device.document.sheets });
    }).catch(() => this.update({ deviceSheets: [] }));
    await this.refresh();
  }

  replaceDocument(document: CharacterCanonDocument): boolean {
    if (!this.live()) return false;
    this.mutation += 1;
    const status = this.options.ownerId === null ? "local" : this.state.conflict ? "conflict"
      : !this.serverReady ? (this.state.status === "error" ? "error" : "loading") : "pending";
    this.update({ document, dirty: true, status, issue: status === "error" ? this.state.issue : null });
    void this.persist();
    this.scheduleSave();
    return true;
  }

  private scheduleSave(): void {
    if (this.timer) clearTimeout(this.timer);
    if (!this.live() || !this.serverReady || !this.state.hydrated || this.state.conflict || this.busy) return;
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, 400);
  }

  private assertOwner(snapshot: CharacterCanonSnapshot): void {
    if (snapshot.ownerId !== this.options.ownerId) throw new CanonSyncError("auth");
  }

  private fail(error: unknown): void {
    if (!this.live()) return;
    this.serverReady = false;
    if (error instanceof CanonSyncError && error.kind === "conflict" && error.latest) {
      if (error.latest.ownerId !== this.options.ownerId) {
        this.update({ status: "error", issue: "auth" });
        return;
      }
      this.update({ status: "conflict", conflict: error.latest, issue: null });
      return;
    }
    this.update({ status: "error", issue: error instanceof CanonSyncError && error.kind !== "conflict" ? error.kind : "network" });
  }

  async refresh(): Promise<void> {
    if (!this.live() || !this.state.hydrated || this.busy || !this.options.transport) return;
    if (this.timer) clearTimeout(this.timer);
    this.busy = true;
    this.update({ status: "loading", issue: null });
    try {
      const remote = await this.options.transport.get(this.abort.signal);
      if (!this.live()) return;
      this.assertOwner(remote);
      if (this.state.baseRevision !== null && remote.revision < this.state.baseRevision) throw new CanonSyncError("network");
      this.serverReady = true;
      // 응답을 잃은 PUT은 같은 문서를 다시 생성하지 않고 GET 내용으로 확정한다.
      const sameDocument = JSON.stringify(remote.document) === JSON.stringify(this.state.document);
      if (!this.state.dirty || sameDocument) {
        this.update({ document: remote.document, baseRevision: remote.revision, dirty: false, status: "synced", conflict: null });
      } else if (this.state.baseRevision === remote.revision || (this.state.baseRevision === null && remote.revision === 0)) {
        this.update({ baseRevision: remote.revision, status: "pending", conflict: null });
      } else {
        this.update({ status: "conflict", conflict: remote });
      }
      void this.persist();
    } catch (error) { this.fail(error); }
    finally { this.busy = false; }
    if (this.state.dirty && !this.state.conflict && this.serverReady) this.scheduleSave();
  }

  async flush(): Promise<void> {
    if (!this.live() || this.busy || !this.serverReady || !this.state.dirty || this.state.conflict
      || this.state.baseRevision === null || !this.options.transport) return;
    if (this.timer) clearTimeout(this.timer);
    const issue = documentIssue(this.state.document);
    if (issue) { this.update({ status: "error", issue }); return; }
    const sentMutation = this.mutation;
    const document = this.state.document;
    const revision = this.state.baseRevision;
    this.busy = true;
    this.update({ status: "saving", issue: null });
    try {
      const saved = await this.options.transport.save(revision, document, this.abort.signal);
      if (!this.live()) return;
      this.assertOwner(saved);
      const stillCurrent = sentMutation === this.mutation;
      this.update({
        baseRevision: saved.revision,
        ...(stillCurrent ? { document: saved.document } : {}),
        dirty: !stillCurrent, status: stillCurrent ? "synced" : "pending", conflict: null,
      });
      void this.persist();
    } catch (error) { this.fail(error); }
    finally { this.busy = false; }
    if (this.state.dirty && this.serverReady && !this.state.conflict && this.state.status !== "error") this.scheduleSave();
  }

  async retry(): Promise<void> {
    if (!this.live()) return;
    await this.persist();
    await this.refresh();
  }

  resolveConflict(choice: "server" | "local"): void {
    const latest = this.state.conflict;
    if (!this.live() || !latest) return;
    this.mutation += 1;
    this.serverReady = true;
    this.update({
      baseRevision: latest.revision, conflict: null, issue: null,
      ...(choice === "server"
        ? { document: latest.document, dirty: false, status: "synced" }
        : { dirty: true, status: "pending" }),
    });
    void this.persist();
    if (choice === "local") this.scheduleSave();
  }

  importDeviceSheets(): void {
    if (!this.live() || !this.state.hydrated || this.options.ownerId === null || this.state.deviceImportCompleted) return;
    // 식별자를 새로 발급하고 타 계정 소유일 수 있는 패널 사용 기록은 복사하지 않는다.
    const copies = this.state.deviceSheets.map((sheet) => buildCharacterCanonSheet(sheet));
    this.update({ deviceImportCompleted: true });
    this.replaceDocument({ ...this.state.document, sheets: [...this.state.document.sheets, ...copies] });
  }

  dispose(): void {
    this.disposed = true;
    this.abort.abort();
    if (this.timer) clearTimeout(this.timer);
  }
}
