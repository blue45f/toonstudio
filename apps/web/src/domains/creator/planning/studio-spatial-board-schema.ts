import { z } from "zod";

export const SPATIAL_BOARD_TEXT_LIMIT = 200_000;
const text = z.string().max(SPATIAL_BOARD_TEXT_LIMIT);
const id = z.string().min(1).max(256);
const number = z.number().finite();
const image = z.string().max(18 * 1024 * 1024).regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u);

export const spatialStoryBoardSchema = z.object({
  rootBoardId: id,
  boards: z.record(id, z.object({ id, parentBoardId: id.nullable(), titleKo: text, summaryKo: text })),
  nodes: z.array(z.object({
    id, boardId: id, kind: z.enum(["scene-card", "character-note", "reference-image", "sub-board", "sticky"]),
    titleKo: text, bodyKo: text, x: number, y: number, width: number, height: number, tags: z.array(text).max(200),
    targetSubBoardId: id.optional(),
    imageDataUrl: image.optional(),
    assetCategory: z.enum(["character", "location", "prop"]).optional(),
    lensTag: text.optional(),
  })).max(10_000),
  arrows: z.array(z.object({ id, boardId: id, fromNodeId: id, toNodeId: id, labelKo: text.optional(), curveOffsetPx: number.optional() })).max(20_000),
});

/** Device snapshots fail closed: malformed graph references must not reach the canvas. */
export const moodboardSpatialSnapshotSchema = spatialStoryBoardSchema.refine((doc) => {
  const boards = new Map(Object.entries(doc.boards));
  if (boards.size > 2_000 || boards.get(doc.rootBoardId)?.parentBoardId !== null) return false;

  const rooted = new Set([doc.rootBoardId]);
  for (const [key, board] of boards) {
    if (key !== board.id || !joinRoot(key, boards, rooted)) return false;
  }

  const nodes = new Map<string, string>();
  for (const node of doc.nodes) {
    if (nodes.has(node.id) || !boards.has(node.boardId) || node.width <= 0 || node.height <= 0) return false;
    if (node.kind === "sub-board") {
      if (!node.targetSubBoardId || boards.get(node.targetSubBoardId)?.parentBoardId !== node.boardId) return false;
    } else if (node.targetSubBoardId !== undefined) return false;
    nodes.set(node.id, node.boardId);
  }

  const edges = new Set<string>();
  for (const arrow of doc.arrows) {
    if (edges.has(arrow.id) || arrow.fromNodeId === arrow.toNodeId
      || nodes.get(arrow.fromNodeId) !== arrow.boardId || nodes.get(arrow.toNodeId) !== arrow.boardId) return false;
    edges.add(arrow.id);
  }
  return true;
});

function joinRoot(
  key: string,
  boards: ReadonlyMap<string, { parentBoardId: string | null }>,
  rooted: Set<string>,
): boolean {
  const path = new Set<string>();
  let current: string | null | undefined = key;
  while (current && !rooted.has(current)) {
    if (path.has(current)) return false;
    path.add(current);
    current = boards.get(current)?.parentBoardId;
  }
  if (!current) return false;
  for (const boardId of path) rooted.add(boardId);
  return true;
}
