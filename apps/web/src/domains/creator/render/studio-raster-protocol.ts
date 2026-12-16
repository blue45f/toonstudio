/** 워커 사이에는 타일 리비전과 대여권만 전달한다. texture/device는 워커 소유다. */
export interface RevisionRef {
  readonly documentId: string;
  readonly layerId: string;
  readonly revision: string;
  readonly engineEpoch: number;
}

export interface SnapshotRef extends RevisionRef {
  readonly leaseId: string;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type RasterRequest =
  | { type: "upload"; revision: RevisionRef; width: number; height: number }
  | { type: "retain" | "release"; source: SnapshotRef }
  | { type: "wand"; source: SnapshotRef; seedX: number; seedY: number; tolerance: number; contiguous: boolean }
  | { type: "restore-brush"; current: SnapshotRef; source: SnapshotRef; weight: SnapshotRef;
      revision: string; opacity: number; alphaLocked: boolean }
  | { type: "read-rgba"; source: SnapshotRef; rect: Rect };

export type RasterReply =
  | { type: "retained"; snapshot: SnapshotRef }
  | { type: "released" }
  | { type: "rgba"; bytes: Uint8Array<ArrayBuffer> };
