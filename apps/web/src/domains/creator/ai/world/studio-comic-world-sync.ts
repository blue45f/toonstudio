import {
  StudioComicWorldDocumentSchema, type StudioComicWorldDocument, type StudioComicWorldSnapshot,
} from "@toonstudio/contracts/studio-comic-world";

import { emptyStudioComicWorldLocalSnapshot, queueStudioComicWorldLocalOperation, StudioComicWorldLocalConflict,
  type StudioComicWorldLocalSnapshot, type StudioComicWorldLocalStore } from "./studio-comic-world-store";
import { StudioComicWorldSyncError, type StudioComicWorldTransport } from "./studio-comic-world-transport";

export interface StudioComicWorldState extends StudioComicWorldLocalSnapshot {
  readonly revision: number;
  readonly ready: boolean;
  readonly status: "loading" | "local" | "pending" | "saving" | "synced" | "conflict" | "error";
  readonly error: string | null;
  readonly localError: boolean;
  readonly conflict: StudioComicWorldSnapshot | null;
  readonly deviceConflict: StudioComicWorldLocalSnapshot | null;
}

export function initialStudioComicWorldState(ownerId: string | null): StudioComicWorldState {
  return { ...emptyStudioComicWorldLocalSnapshot(ownerId), revision: 0, ready: false, status: "loading",
    error: null, localError: false, conflict: null, deviceConflict: null };
}

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const confirmedInstances = (document: StudioComicWorldDocument) => Object.fromEntries(document.places.map(place => [place.id, place.instanceId]));

/** 서버가 정규화한 새 instanceId만 반영하고 요청 중에 고친 본문·삭제·새 장소는 보존한다. */
export function rebaseStudioComicWorldMetadata(current: StudioComicWorldDocument, sent: StudioComicWorldDocument, saved: StudioComicWorldDocument): StudioComicWorldDocument {
  return { ...current, places: current.places.map(place => {
    const original = sent.places.find(item => item.id === place.id && item.instanceId === place.instanceId);
    const remote = saved.places.find(item => item.id === place.id);
    if (!original || !remote) return place;
    if (equal(place, original)) return remote;
    return { ...place, instanceId: remote.instanceId, createdAt: remote.createdAt,
      revision: Math.max(place.revision, remote.revision + 1) };
  }) };
}

export class StudioComicWorldSyncSession {
  private state: StudioComicWorldState;
  private readonly abort = new AbortController();
  private disposed = false;
  private busy = false;
  private serverReady = false;
  private mutation = 0;
  private localBusy = false;
  private persistedRevision = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: {
    readonly ownerId: string | null;
    readonly store: StudioComicWorldLocalStore;
    readonly transport: StudioComicWorldTransport | null;
    readonly isCurrent: () => boolean;
    readonly onChange: (state: StudioComicWorldState) => void;
  }) { this.state = initialStudioComicWorldState(options.ownerId); }

  getState(): StudioComicWorldState { return this.state; }
  private live(): boolean { return !this.disposed && this.options.isCurrent(); }
  private update(patch: Partial<StudioComicWorldState>): void {
    if (!this.live()) return;
    this.state = { ...this.state, ...patch };
    this.state = { ...this.state, revision: this.state.baseRevision ?? this.state.localRevision };
    this.options.onChange(this.state);
  }

  private async persist(): Promise<void> {
    if (!this.state.ready) return;
    await queueStudioComicWorldLocalOperation(this.options.store, this.options.ownerId, async () => {
      if (!this.options.isCurrent()) throw new Error("편집 계정이 바뀌었어요.");
      const { ownerId, document, baseRevision, dirty, confirmedInstances: instances, baseRules } = this.state;
      try {
        const next = await this.options.store.write({ version: 1, ownerId, document, baseRevision, dirty,
          localRevision: this.persistedRevision, confirmedInstances: instances, baseRules }, this.persistedRevision, this.options.isCurrent);
        this.persistedRevision = next.localRevision;
        this.update({ localRevision: next.localRevision, localError: false });
      } catch (cause) {
        this.update({ localError: true, ...(cause instanceof StudioComicWorldLocalConflict ? { deviceConflict: cause.latest, status: "conflict" as const } : {}),
          error: cause instanceof Error ? cause.message : "기기에 세계관을 저장하지 못했어요." });
        throw cause;
      }
    });
  }

  async initialize(): Promise<void> {
    try {
      const loaded = await queueStudioComicWorldLocalOperation(this.options.store, this.options.ownerId, () => this.options.store.read(this.options.ownerId));
      if (!this.live()) return;
      this.persistedRevision = loaded.localRevision;
      this.update({ ...loaded, ready: true, status: this.options.ownerId === null ? "local" : "loading" });
      await this.refresh();
    } catch (cause) { this.update({ status: "error", localError: true, error: cause instanceof Error ? cause.message : "기기 자료실을 열지 못했어요." }); }
  }

  async saveDocument(document: StudioComicWorldDocument, expectedLocalRevision: number): Promise<void> {
    if (!this.live() || !this.state.ready) throw new Error("자료실을 먼저 불러와 주세요.");
    if (this.state.deviceConflict) throw new Error("다른 창의 저장본과 현재 초안을 먼저 비교해 주세요.");
    if (this.localBusy) throw new Error("앞선 기기 저장이 끝난 뒤 다시 시도해 주세요.");
    if (this.state.localRevision !== expectedLocalRevision) throw new Error("자료실이 바뀌었어요. 입력을 보존했으니 최신 내용과 비교해 주세요.");
    const checked = StudioComicWorldDocumentSchema.safeParse(document);
    if (!checked.success) throw new Error("장소는 64개, 별칭은 8개, 규칙은 32개까지 저장할 수 있어요. 이름·설명·참조 이미지의 형식과 길이를 확인해 주세요. 입력을 잘라내지 않았어요.");
    this.mutation += 1;
    this.update({ document: checked.data, dirty: true, error: null,
      status: this.options.ownerId === null ? "local" : this.state.conflict ? "conflict" : "pending" });
    this.localBusy = true;
    try { await this.persist(); this.schedule(); }
    finally { this.localBusy = false; }
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    if (!this.live() || !this.serverReady || this.busy || this.state.conflict || this.state.localError) return;
    this.timer = setTimeout(() => { this.timer = null; void this.sync(); }, 400);
  }

  private fail(cause: unknown): void {
    this.serverReady = false;
    if (cause instanceof StudioComicWorldLocalConflict) {
      this.update({ status: "conflict", deviceConflict: cause.latest, localError: true, error: cause.message });
    } else if (cause instanceof StudioComicWorldSyncError && cause.kind === "conflict" && cause.latest?.ownerId === this.options.ownerId) {
      this.update({ status: "conflict", conflict: cause.latest, error: cause.message });
    } else this.update({ status: "error", error: cause instanceof Error ? cause.message : "세계관 동기화에 실패했어요." });
  }

  private acceptOwner(remote: StudioComicWorldSnapshot): void {
    if (remote.ownerId !== this.options.ownerId) throw new StudioComicWorldSyncError("auth");
    if (remote.revision < (this.state.baseRevision ?? 0)) throw new StudioComicWorldSyncError("network");
  }

  async refresh(): Promise<void> {
    if (!this.live() || !this.state.ready || this.busy || !this.options.transport) return;
    if (this.timer) clearTimeout(this.timer);
    this.busy = true; this.update({ status: "loading", error: null });
    try {
      const remote = await this.options.transport.get(this.abort.signal);
      if (!this.live()) return;
      this.acceptOwner(remote); this.serverReady = true;
      if (!this.state.dirty || equal(this.state.document, remote.document)) {
        this.update({ document: remote.document, baseRevision: remote.revision, baseRules: remote.document.rules,
          confirmedInstances: confirmedInstances(remote.document), dirty: false, status: "synced", conflict: null });
      } else if (this.state.baseRevision === remote.revision || this.state.baseRevision === null && remote.revision === 0) {
        this.update({ baseRevision: remote.revision, baseRules: remote.document.rules,
          confirmedInstances: confirmedInstances(remote.document), status: "pending", conflict: null });
      } else this.update({ status: "conflict", conflict: remote, error: "다른 기기의 변경이 있어요. 현재 초안을 보존했어요." });
      await this.persist();
    } catch (cause) { this.fail(cause); }
    finally { this.busy = false; }
    if (this.state.dirty) this.schedule();
  }

  async sync(): Promise<void> {
    if (!this.live() || this.busy || !this.state.ready || this.state.conflict || !this.options.transport) return;
    if (!this.serverReady || this.state.baseRevision === null) { await this.refresh(); return; }
    if (!this.state.dirty) return;
    if (this.timer) clearTimeout(this.timer);
    this.busy = true;
    try {
      await this.persist();
      if (!this.live()) return;
      const sent = this.state.document;
      const mutation = this.mutation;
      const revision = this.state.baseRevision;
      if (revision === null) return;
      this.update({ status: "saving", error: null });
      const saved = await this.options.transport.save(revision, sent, this.abort.signal);
      if (!this.live()) return;
      this.acceptOwner(saved);
      const current = mutation === this.mutation;
      this.update({ document: current ? saved.document : rebaseStudioComicWorldMetadata(this.state.document, sent, saved.document),
        baseRevision: saved.revision, baseRules: saved.document.rules, confirmedInstances: confirmedInstances(saved.document),
        dirty: !current, status: current ? "synced" : "pending", conflict: null });
      await this.persist();
    } catch (cause) { this.fail(cause); }
    finally { this.busy = false; }
    if (this.state.dirty) this.schedule();
  }

  async retry(): Promise<void> {
    if (!this.live()) return;
    if (this.state.deviceConflict) return;
    if (!this.state.ready) { await this.initialize(); return; }
    await this.persist();
    await this.refresh();
  }

  async resolveConflict(choice: "local" | "server"): Promise<void> {
    const latest = this.state.conflict;
    if (!this.live() || !latest) return;
    this.mutation += 1; this.serverReady = true;
    this.update({ document: choice === "server" ? latest.document : this.state.document,
      baseRevision: latest.revision, baseRules: latest.document.rules, confirmedInstances: confirmedInstances(latest.document),
      dirty: choice === "local", status: choice === "local" ? "pending" : "synced", conflict: null, error: null });
    await this.persist();
    if (choice === "local") this.schedule();
  }

  async resolveDeviceConflict(choice: "local" | "device"): Promise<void> {
    const latest = this.state.deviceConflict;
    if (!this.live() || !latest || latest.ownerId !== this.options.ownerId) return;
    this.mutation += 1;
    this.persistedRevision = latest.localRevision;
    const document = choice === "device" ? latest.document : this.state.document;
    this.update({ ...latest, document, dirty: choice === "local" || latest.dirty,
      deviceConflict: null, localError: false, error: null, status: this.options.ownerId === null ? "local" : "pending" });
    if (choice === "local") await this.persist();
    await this.refresh();
  }

  dispose(): void { this.disposed = true; this.abort.abort(); if (this.timer) clearTimeout(this.timer); }
}
