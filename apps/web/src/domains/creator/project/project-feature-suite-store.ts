import { initialScriptPanels } from "../planning/story-panel-source";
import type { StudioStoryBeat } from "../planning/storyboard-planner";
import type {
  StudioTemplateDefinition,
  StudioTemplateValue,
} from "./template-system";

export const STUDIO_PROJECT_FEATURE_SUITE_UPDATED_EVENT =
  "toonspectrum:studio-project-feature-suite-updated";

export interface StudioProjectFeatureSuiteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StudioProjectFeatureSuiteEventTarget {
  dispatchEvent(event: Event): boolean;
}

export interface StudioProjectFeatureSuiteState {
  readonly schemaVersion: 1;
  readonly projectId: string;
  readonly updatedAt: string;
  readonly storyBeats: readonly StudioStoryBeat[];
  /** 새 작품을 시작할 때 고른 템플릿. 고르지 않았으면 비워 둔다. */
  readonly design: {
    readonly template: StudioTemplateDefinition | null;
    readonly values: Readonly<Record<string, StudioTemplateValue>>;
  };
}

export type StudioProjectFeatureSuiteUpdater = (
  current: StudioProjectFeatureSuiteState,
) => StudioProjectFeatureSuiteState;

function normalizedProjectId(projectId: string): string {
  const value = projectId.trim();
  if (!value || value === "." || value === ".." || value.includes("\\")) {
    throw new Error("A valid project id is required.");
  }
  return value;
}

function validTimestamp(value: string): string {
  if (!Number.isFinite(Date.parse(value))) {
    throw new Error("A valid feature-suite timestamp is required.");
  }
  return value;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function hasReadablePanels(value: unknown): value is readonly StudioStoryBeat[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  for (const item of value) {
    const beat = record(item);
    if (!beat || typeof beat.id !== "string" || !beat.id.trim() || ids.has(beat.id)
      || typeof beat.sceneId !== "string" || !Number.isSafeInteger(beat.order)
      || typeof beat.summary !== "string" || typeof beat.dialogue !== "string"
      || !Array.isArray(beat.characterIds)) return false;
    ids.add(beat.id);
  }
  return true;
}

export function studioProjectFeatureSuiteStorageKey(projectId: string): string {
  return `toonspectrum:studio-project-feature-suite:v1:${encodeURIComponent(normalizedProjectId(projectId))}`;
}

export function createDefaultStudioProjectFeatureSuite(
  projectId: string,
  updatedAt = new Date().toISOString(),
): StudioProjectFeatureSuiteState {
  const id = normalizedProjectId(projectId);
  const at = validTimestamp(updatedAt);
  const characterId = "character:lead";

  return {
    schemaVersion: 1,
    projectId: id,
    updatedAt: at,
    storyBeats: initialScriptPanels([
      {
        id: "beat:opening",
        sceneId: "scene:opening",
        order: 0,
        kind: "setup",
        summary: "주인공과 공간을 한눈에 보여 주는 도입 장면",
        dialogue: "",
        characterIds: [characterId],
        locationId: "location:opening",
      },
      {
        id: "beat:dialogue",
        sceneId: "scene:opening",
        order: 1,
        kind: "dialogue",
        summary: "주인공이 현재 문제를 독자에게 전달한다",
        dialogue: "이제 정말 시작해야 해.",
        characterIds: [characterId],
        locationId: "location:opening",
      },
      {
        id: "beat:reveal",
        sceneId: "scene:reveal",
        order: 2,
        kind: "reveal",
        summary: "다음 장면을 궁금하게 만드는 반전 정보를 공개한다",
        dialogue: "그런데 문이 먼저 열렸다.",
        characterIds: [characterId],
        locationId: "location:opening",
      },
    ]),
    design: { template: null, values: {} },
  };
}

export function readStudioProjectFeatureSuite(
  storage: StudioProjectFeatureSuiteStorage,
  projectId: string,
): StudioProjectFeatureSuiteState | null {
  const id = normalizedProjectId(projectId);
  const raw = storage.getItem(studioProjectFeatureSuiteStorageKey(id));
  if (!raw) return null;
  try {
    const parsed = record(JSON.parse(raw));
    if (!parsed || parsed.schemaVersion !== 1 || parsed.projectId !== id || !hasReadablePanels(parsed.storyBeats)) return null;
    const defaults = createDefaultStudioProjectFeatureSuite(id);
    const design = record(parsed.design);
    // 아는 칸만 옮긴다. 예전 화면이 저장해 둔 예시 말풍선·3D 방·독자 기록은 다음 저장 때 사라진다.
    return {
      schemaVersion: 1,
      projectId: id,
      updatedAt: typeof parsed.updatedAt === "string" && Number.isFinite(Date.parse(parsed.updatedAt))
        ? parsed.updatedAt
        : defaults.updatedAt,
      storyBeats: parsed.storyBeats,
      design: {
        template: record(design?.template)
          ? design?.template as unknown as StudioTemplateDefinition
          : defaults.design.template,
        values: record(design?.values)
          ? design?.values as unknown as Readonly<Record<string, StudioTemplateValue>>
          : defaults.design.values,
      },
    };
  } catch {
    return null;
  }
}

export function writeStudioProjectFeatureSuite(
  storage: StudioProjectFeatureSuiteStorage,
  state: StudioProjectFeatureSuiteState,
  target?: StudioProjectFeatureSuiteEventTarget,
): StudioProjectFeatureSuiteState {
  const id = normalizedProjectId(state.projectId);
  const next = {
    ...state,
    schemaVersion: 1 as const,
    projectId: id,
    updatedAt: validTimestamp(state.updatedAt),
  };
  storage.setItem(studioProjectFeatureSuiteStorageKey(id), JSON.stringify(next));
  target?.dispatchEvent(new CustomEvent(STUDIO_PROJECT_FEATURE_SUITE_UPDATED_EVENT, {
    detail: next,
  }));
  return next;
}

export function ensureStudioProjectFeatureSuite(
  storage: StudioProjectFeatureSuiteStorage,
  projectId: string,
): StudioProjectFeatureSuiteState {
  const current = readStudioProjectFeatureSuite(storage, projectId);
  if (current) return current;
  if (storage.getItem(studioProjectFeatureSuiteStorageKey(projectId)) !== null) {
    throw new Error("저장한 컷 계획을 읽지 못해 새 계획을 만들지 않았어요.");
  }
  const initial = createDefaultStudioProjectFeatureSuite(projectId);
  return writeStudioProjectFeatureSuite(storage, initial);
}

export function updateStudioProjectFeatureSuite(
  storage: StudioProjectFeatureSuiteStorage,
  projectId: string,
  updater: StudioProjectFeatureSuiteUpdater,
  target?: StudioProjectFeatureSuiteEventTarget,
): StudioProjectFeatureSuiteState {
  const id = normalizedProjectId(projectId);
  const key = studioProjectFeatureSuiteStorageKey(id);
  const before = storage.getItem(key);
  const current = before === null ? createDefaultStudioProjectFeatureSuite(id) : readStudioProjectFeatureSuite(storage, id);
  if (!current) throw new Error("기존 컷 계획을 확인할 수 없어요.");
  const updated = updater(current);
  if (storage.getItem(key) !== before) throw new Error("편집 중에 컷 계획이 바뀌었어요.");
  if (updated.projectId !== id) {
    throw new Error("A feature-suite update cannot change project identity.");
  }
  return writeStudioProjectFeatureSuite(storage, {
    ...updated,
    updatedAt: new Date().toISOString(),
  }, target);
}
