import { parseStudioProjectFile, type StudioProjectFile } from "../project/project-file";
import type { StudioCheckpoint } from "../studio-checkpoints";
import type { StudioRevisionTextDiffEntry } from "../StudioRevisionCompareView";
import { diffStudioProjectRevisions } from "../workspace/revision-diff";
import type { StudioServerRevisionComparison } from "../workspace/server-revision-comparison";

interface CheckpointVisualShape {
  readonly kind: "frame" | "bubble" | "text" | "media" | "stroke" | "lines";
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly points?: string;
}

export interface CheckpointVisualPreview {
  readonly bg: string;
  readonly pageCount: number;
  readonly elementCount: number;
  readonly shapes: readonly CheckpointVisualShape[];
}

interface CheckpointVisualCompareSide {
  readonly id: string;
  readonly label: string;
  readonly createdAt: string;
  readonly preview: CheckpointVisualPreview;
}

export interface CheckpointVisualComparePair {
  readonly before: CheckpointVisualCompareSide;
  readonly after: CheckpointVisualCompareSide;
}

interface LocalCheckpointComparisonResult {
  readonly baseline: StudioCheckpoint;
  readonly target: StudioCheckpoint;
  readonly baselineOrder: number;
  readonly targetOrder: number;
  readonly comparison: StudioServerRevisionComparison;
  readonly visualCompare: CheckpointVisualComparePair;
  readonly textDiffEntries: readonly StudioRevisionTextDiffEntry[];
}

export const CHECKPOINT_PREVIEW_W = 44;
export const CHECKPOINT_PREVIEW_H = 56;
const MAX_PREVIEW_SHAPES = 18;
const SAFE_BG_RE = /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:oklch|rgb|hsl)a?\([^)]+\))$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function checkpointSnapshotMeta(checkpoint: StudioCheckpoint): {
  readonly autoPreRestore: boolean;
  readonly pageCount: number | null;
} {
  const autoPreRestore = /^서버 (?:r|저장 #|버전 #?)\d+ 복원 전(?:\s|$)/u.test(checkpoint.name.trim());
  const payload = checkpoint.payload;
  if (!isRecord(payload) || !Array.isArray(payload.pagesList)) {
    return { autoPreRestore, pageCount: null };
  }
  return { autoPreRestore, pageCount: payload.pagesList.length };
}

export function extractProjectPageLabels(project: unknown): Readonly<Record<string, string>> {
  if (!isRecord(project) || !Array.isArray(project.pagesList)) return {};
  const labels: Record<string, string> = {};
  project.pagesList.forEach((page, index) => {
    if (!isRecord(page) || typeof page.id !== "string") return;
    const rawName = typeof page.name === "string" ? page.name.trim() : "";
    labels[page.id] = rawName || `${index + 1}페이지`;
  });
  return labels;
}

export function extractCheckpointVisualPreview(payload: unknown): CheckpointVisualPreview {
  const empty: CheckpointVisualPreview = {
    bg: "var(--color-canvas)",
    pageCount: 0,
    elementCount: 0,
    shapes: [],
  };
  if (!isRecord(payload) || !Array.isArray(payload.pagesList)) return empty;
  const pages = payload.pagesList.filter(isRecord);
  if (pages.length === 0) return empty;
  const preferredId = typeof payload.currentPageId === "string" ? payload.currentPageId : "";
  const page = pages.find((candidate) => candidate.id === preferredId) ?? pages[0]!;
  const rawBg = typeof page.bg === "string" ? page.bg.trim() : "";
  const bg = SAFE_BG_RE.test(rawBg) ? rawBg : "var(--color-canvas)";
  const canvasW = Math.max(100, finiteNumber(page.canvasW, 800));
  const canvasH = Math.max(100, finiteNumber(page.canvasH, 1200));
  const scaleX = CHECKPOINT_PREVIEW_W / canvasW;
  const scaleY = CHECKPOINT_PREVIEW_H / canvasH;
  const totalElements = pages.reduce(
    (sum, item) => sum + (Array.isArray(item.elements) ? item.elements.length : 0),
    0,
  );
  const elements = Array.isArray(page.elements) ? page.elements.filter(isRecord) : [];
  const shapes: CheckpointVisualShape[] = [];

  for (const element of elements.slice(0, MAX_PREVIEW_SHAPES)) {
    const type = typeof element.type === "string" ? element.type : "";
    const x = clamp(finiteNumber(element.x, 0) * scaleX, 1, CHECKPOINT_PREVIEW_W - 3);
    const y = clamp(finiteNumber(element.y, 0) * scaleY, 1, CHECKPOINT_PREVIEW_H - 3);
    const rawW = finiteNumber(element.width, type === "text" ? canvasW * 0.5 : canvasW * 0.28);
    const rawH = finiteNumber(element.height, type === "text" ? canvasH * 0.08 : canvasH * 0.16);
    const w = clamp(rawW * scaleX, 4, CHECKPOINT_PREVIEW_W - x);
    const h = clamp(rawH * scaleY, 3, CHECKPOINT_PREVIEW_H - y);

    if (type === "draw" && Array.isArray(element.points) && element.points.length >= 4) {
      const pairs: string[] = [];
      const totalPairs = Math.floor(element.points.length / 2);
      const stride = Math.max(1, Math.ceil(totalPairs / 12));
      for (let pairIndex = 0; pairIndex < totalPairs; pairIndex += stride) {
        const px = clamp(finiteNumber(element.points[pairIndex * 2], 0) * scaleX, 1, CHECKPOINT_PREVIEW_W - 1);
        const py = clamp(finiteNumber(element.points[pairIndex * 2 + 1], 0) * scaleY, 1, CHECKPOINT_PREVIEW_H - 1);
        pairs.push(`${px.toFixed(1)},${py.toFixed(1)}`);
      }
      if (pairs.length >= 2) {
        shapes.push({ kind: "stroke", x, y, w, h, points: pairs.join(" ") });
        continue;
      }
    }
    if (type === "frame") shapes.push({ kind: "frame", x, y, w, h });
    else if (type === "bubble") shapes.push({ kind: "bubble", x, y, w, h });
    else if (type === "text") shapes.push({ kind: "text", x, y, w, h });
    else if (type === "focusLines" || type === "speedLines") shapes.push({ kind: "lines", x, y, w, h });
    else shapes.push({ kind: "media", x, y, w, h });
  }

  return { bg, pageCount: pages.length, elementCount: totalElements, shapes };
}

function normalizePayloadToProject(payload: unknown, fallbackTitle: string): StudioProjectFile {
  try {
    return parseStudioProjectFile(payload);
  } catch {
    const raw = isRecord(payload) ? payload : {};
    const rawPages = Array.isArray(raw.pagesList) ? raw.pagesList.filter(isRecord) : [];
    const pagesList = (rawPages.length > 0 ? rawPages : [{ id: "page-1", elements: [] }]).map((page, index) => ({
      ...page,
      id: typeof page.id === "string" && page.id.trim() ? page.id : `page-${index + 1}`,
      elements: Array.isArray(page.elements) ? page.elements : [],
      bg: typeof page.bg === "string" ? page.bg : "#ffffff",
      bgGrad: Array.isArray(page.bgGrad) ? page.bgGrad.filter((entry): entry is string => typeof entry === "string") : null,
      canvasH: typeof page.canvasH === "number" && Number.isFinite(page.canvasH) && page.canvasH > 0 ? page.canvasH : 1800,
    }));
    return parseStudioProjectFile({
      version: 2,
      title: typeof raw.title === "string" ? raw.title : fallbackTitle,
      pagesList,
    });
  }
}

function collectPageLabels(project: StudioProjectFile): Record<string, string> {
  const labels: Record<string, string> = {};
  project.pagesList.forEach((page, index) => {
    const rawName = "name" in page && typeof page.name === "string" ? page.name.trim() : "";
    labels[page.id] = rawName || `${index + 1}페이지`;
  });
  return labels;
}

function collectTextDiffEntries(
  baselineProject: StudioProjectFile,
  targetProject: StudioProjectFile,
  pageLabels: Readonly<Record<string, string>>,
): readonly StudioRevisionTextDiffEntry[] {
  const readTextElements = (project: StudioProjectFile) => {
    const map = new Map<string, { readonly label: string; readonly text: string }>();
    for (const page of project.pagesList) {
      const pageLabel = pageLabels[page.id] ?? page.id;
      for (const element of page.elements) {
        if (!isRecord(element) || typeof element.id !== "string" || typeof element.text !== "string") continue;
        map.set(`${page.id}:${element.id}`, { label: `${pageLabel} · 대사`, text: element.text });
      }
    }
    return map;
  };
  const beforeMap = readTextElements(baselineProject);
  const afterMap = readTextElements(targetProject);
  const entries: StudioRevisionTextDiffEntry[] = [];
  for (const key of new Set([...beforeMap.keys(), ...afterMap.keys()])) {
    const before = beforeMap.get(key);
    const after = afterMap.get(key);
    const beforeText = before?.text ?? "";
    const afterText = after?.text ?? "";
    if (beforeText === afterText) continue;
    entries.push({ id: key, label: after?.label ?? before?.label ?? "대사", beforeText, afterText });
    if (entries.length >= 6) break;
  }
  return entries;
}

function resolveCheckpointCompareBaseline(
  checkpoints: readonly StudioCheckpoint[],
  target: StudioCheckpoint,
): StudioCheckpoint | null {
  if (checkpoints.length < 2) return null;
  const chronological = [...checkpoints].reverse();
  const targetIndex = chronological.findIndex((item) => item.id === target.id);
  if (targetIndex < 0) return null;
  if (targetIndex > 0) return chronological[targetIndex - 1] ?? null;
  return chronological[chronological.length - 1] ?? null;
}

export function buildLocalCheckpointComparison(
  checkpoints: readonly StudioCheckpoint[],
  target: StudioCheckpoint,
): LocalCheckpointComparisonResult | null {
  const baseline = resolveCheckpointCompareBaseline(checkpoints, target);
  if (!baseline) return null;
  const chronological = [...checkpoints].reverse();
  const baselineOrder = chronological.findIndex((item) => item.id === baseline.id) + 1;
  const targetOrder = chronological.findIndex((item) => item.id === target.id) + 1;
  const baselineProject = normalizePayloadToProject(baseline.payload, baseline.name);
  const targetProject = normalizePayloadToProject(target.payload, target.name);
  const pageLabels = { ...collectPageLabels(baselineProject), ...collectPageLabels(targetProject) };
  const localToTarget = diffStudioProjectRevisions(baselineProject, targetProject);
  const serverToLocal = diffStudioProjectRevisions(baselineProject, baselineProject);

  return {
    baseline,
    target,
    baselineOrder: Math.max(1, baselineOrder),
    targetOrder: Math.max(1, targetOrder),
    comparison: {
      baseRevision: Math.max(1, baselineOrder),
      targetRevision: Math.max(1, targetOrder),
      localToTarget,
      serverToLocal,
      publicationImpact: { statusChange: null, changedRelations: [] },
      pageLabels,
    },
    visualCompare: {
      before: {
        id: baseline.id,
        label: baseline.name,
        createdAt: baseline.createdAt,
        preview: extractCheckpointVisualPreview(baseline.payload),
      },
      after: {
        id: target.id,
        label: target.name,
        createdAt: target.createdAt,
        preview: extractCheckpointVisualPreview(target.payload),
      },
    },
    textDiffEntries: collectTextDiffEntries(baselineProject, targetProject, pageLabels),
  };
}
