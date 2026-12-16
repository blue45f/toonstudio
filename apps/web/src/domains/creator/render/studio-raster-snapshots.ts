import type { RevisionRef, SnapshotRef } from "./studio-raster-protocol";

interface Tile {
  readonly revision: RevisionRef;
  readonly texture: GPUTexture;
  pins: number;
}

/** 수정한 타일만 새 텍스처로 발행하고, 나머지는 같은 불변 타일을 pin한다. */
export class RasterSnapshots {
  private readonly leases = new Map<string, Tile>();

  publish(revision: RevisionRef, texture: GPUTexture): SnapshotRef {
    const { documentId, layerId, engineEpoch, revision: id } = revision;
    return this.pin({ revision: { documentId, layerId, engineEpoch, revision: id }, texture, pins: 0 });
  }

  private pin(tile: Tile): SnapshotRef {
    const leaseId = crypto.randomUUID();
    this.leases.set(leaseId, tile);
    tile.pins += 1;
    return { ...tile.revision, leaseId };
  }

  private lookup(ref: SnapshotRef): Tile {
    const tile = this.leases.get(ref.leaseId);
    if (!tile || tile.revision.documentId !== ref.documentId || tile.revision.layerId !== ref.layerId
      || tile.revision.revision !== ref.revision || tile.revision.engineEpoch !== ref.engineEpoch) {
      throw new Error("stale-raster-snapshot");
    }
    return tile;
  }

  resolve(ref: SnapshotRef) {
    return this.lookup(ref).texture;
  }

  retainReadbackSnapshot(ref: SnapshotRef) {
    return this.pin(this.lookup(ref));
  }

  release(ref: SnapshotRef) {
    if (!this.leases.has(ref.leaseId)) return;
    const tile = this.lookup(ref);
    this.leases.delete(ref.leaseId);
    tile.pins -= 1;
    // 작업 큐는 직렬이다. submit 이후 destroy해도 이미 제출한 명령은 WebGPU가 보존한다.
    if (tile.pins === 0) tile.texture.destroy();
  }

  dispose() {
    for (const tile of new Set(this.leases.values())) tile.texture.destroy();
    this.leases.clear();
  }
}
