export const STUDIO_BG3D_SHOT_THUMBNAIL_SIZE = 256;
export const STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT = 64;
export const STUDIO_BG3D_SHOT_THUMBNAIL_MAX_BYTES = 512 * 1024;
export const STUDIO_BG3D_SHOT_THUMBNAIL_TOTAL_BYTES = 24 * 1024 * 1024;

export interface StudioBg3dShotThumbnailArtifact {
  readonly shotId: string;
  readonly width: number;
  readonly height: number;
  readonly blob: Blob;
}
export interface StudioBg3dShotThumbnail {
  readonly shotId: string;
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
  readonly url: string;
  readonly stale: boolean;
}

/** 정본 밖의 세션 캐시다. 임시 PNG와 게시된 URL을 합산해 예산을 제한한다. */
export class StudioBg3dShotThumbnailCache {
  private readonly entries = new Map<string, StudioBg3dShotThumbnail>();
  private readonly pending = new Map<string, StudioBg3dShotThumbnailArtifact>();
  private readonly listeners = new Set<() => void>();
  private snapshot: readonly StudioBg3dShotThumbnail[] = Object.freeze([]);
  private owner: object | null = null;
  private revision: number | null = null;
  constructor(private readonly urls = { create: (blob: Blob) => URL.createObjectURL(blob), revoke: (url: string) => URL.revokeObjectURL(url) }) {}
  readonly subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  readonly getSnapshot = (): readonly StudioBg3dShotThumbnail[] => this.snapshot;
  private publish(): void { this.snapshot = Object.freeze([...this.entries.values()]); for (const listener of this.listeners) listener(); }
  get byteLength(): number {
    let bytes = 0; for (const item of this.entries.values()) bytes += item.byteLength;
    for (const item of this.pending.values()) bytes += item.blob.size; return bytes;
  }
  begin(): object { this.pending.clear(); this.owner = {}; return this.owner; }
  remove(shotId: string, expectedUrl?: string): void {
    const entry = this.entries.get(shotId); if (!entry || (expectedUrl !== undefined && entry.url !== expectedUrl)) return;
    this.entries.delete(shotId); this.urls.revoke(entry.url); this.publish();
  }
  private checkArtifact(owner: object, artifact: StudioBg3dShotThumbnailArtifact): void {
    if (owner !== this.owner) throw new Error("닫힌 미리보기 요청의 결과를 보관하지 않았어요.");
    if (!artifact.shotId || !Number.isSafeInteger(artifact.width) || !Number.isSafeInteger(artifact.height)
      || artifact.width < 1 || artifact.height < 1 || artifact.width > STUDIO_BG3D_SHOT_THUMBNAIL_SIZE || artifact.height > STUDIO_BG3D_SHOT_THUMBNAIL_SIZE
      || artifact.blob.type !== "image/png" || artifact.blob.size < 1 || artifact.blob.size > STUDIO_BG3D_SHOT_THUMBNAIL_MAX_BYTES) {
      throw new Error("미리보기 PNG의 크기 또는 형식이 안전 한도를 벗어났어요.");
    }
  }
  private createEntry(item: StudioBg3dShotThumbnailArtifact): StudioBg3dShotThumbnail {
    return Object.freeze({ shotId: item.shotId, width: item.width, height: item.height,
      byteLength: item.blob.size, url: this.urls.create(item.blob), stale: false });
  }
  /** 사진 한 장은 새 URL까지 준비한 뒤 교체한다. 실패 시 기존 사진이나 다른 컷을 지우지 않는다. */
  replace(owner: object, artifact: StudioBg3dShotThumbnailArtifact, expectedUrl: string): void {
    this.checkArtifact(owner, artifact);
    const original = this.entries.get(artifact.shotId);
    if (this.pending.size || !original || original.stale || original.url !== expectedUrl) {
      throw new Error("다시 찍을 구도 사진이 바뀌었어요.");
    }
    if (this.byteLength - original.byteLength + artifact.blob.size > STUDIO_BG3D_SHOT_THUMBNAIL_TOTAL_BYTES) {
      throw new Error("구도 사진의 보관 한도를 넘었어요.");
    }
    this.entries.set(artifact.shotId, this.createEntry(artifact));
    this.owner = null;
    this.urls.revoke(original.url);
    this.publish();
  }
  stage(owner: object, artifact: StudioBg3dShotThumbnailArtifact): void {
    this.checkArtifact(owner, artifact);
    const replaced = this.pending.get(artifact.shotId)?.blob.size ?? 0;
    this.remove(artifact.shotId);
    while (this.entries.size && (this.byteLength - replaced + artifact.blob.size > STUDIO_BG3D_SHOT_THUMBNAIL_TOTAL_BYTES
      || this.entries.size + this.pending.size + (this.pending.has(artifact.shotId) ? 0 : 1) > STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT)) {
      const oldest = this.entries.keys().next().value; if (oldest === undefined) break; this.remove(oldest);
    }
    if (this.byteLength - replaced + artifact.blob.size > STUDIO_BG3D_SHOT_THUMBNAIL_TOTAL_BYTES
      || this.pending.size + (this.pending.has(artifact.shotId) ? 0 : 1) > STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT) {
      throw new Error("미리보기 합계가 64개 또는 24MiB 한도를 넘었어요. 컷을 나누어 갱신해 주세요.");
    }
    this.pending.set(artifact.shotId, Object.freeze({ ...artifact }));
  }
  commit(owner: object, revision: number): void {
    if (owner !== this.owner) throw new Error("이미 종료된 미리보기 결과를 게시하지 않았어요.");
    const created: StudioBg3dShotThumbnail[] = [];
    try {
      for (const item of this.pending.values()) created.push(this.createEntry(item));
    } catch (cause) { for (const item of created) this.urls.revoke(item.url); this.pending.clear(); this.owner = null; throw cause; }
    for (const item of created) this.entries.set(item.shotId, item);
    this.pending.clear(); this.owner = null; this.revision = revision; this.publish();
  }
  discard(owner: object): void { if (owner === this.owner) { this.pending.clear(); this.owner = null; } }
  reconcile(revision: number, shotIds: ReadonlySet<string>): void {
    let changed = false;
    for (const [id, entry] of this.entries) {
      if (!shotIds.has(id)) { this.entries.delete(id); this.urls.revoke(entry.url); changed = true; }
      else if (this.revision !== revision && !entry.stale) { this.entries.set(id, Object.freeze({ ...entry, stale: true })); changed = true; }
    }
    this.revision = revision; if (changed) this.publish();
  }
  clear(): void {
    this.owner = null; this.pending.clear(); for (const entry of this.entries.values()) this.urls.revoke(entry.url);
    this.entries.clear(); this.revision = null; this.publish();
  }
}
