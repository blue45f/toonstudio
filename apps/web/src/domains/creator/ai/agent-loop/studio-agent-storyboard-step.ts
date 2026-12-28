import type { StudioAsset } from "../../assets/asset-library";
import type { SerialReverseAssetMetadata } from "../../assets/serial-reverse-asset-store";
import type { PageState } from "../../project/page-state";
import type { RecurringLocationRecord } from "../../reverse-kit/recurring-location-bank-store";
import type { UserPosePresetRecord } from "../../reverse-kit/user-pose-preset-store";
import {
  assembleStoryboardCanvas,
  type AssembleStoryboardCanvasResult,
  type StoryboardAssemblyMode,
  type StoryboardCutPreview,
  type StoryboardScenarioCodec,
  type StoryboardWorldviewCharacterHint,
} from "../storyboard-canvas-assembler";
import {
  createAgentPlanStep,
  type StudioAgentPlan,
  type StudioAgentTransportResponse,
} from "./studio-agent-plan-runner";

export const AGENT_ASSEMBLED_PAGE_HANDOFF_KEY = "toonstudio:agent-assembled-page";

const REVERSE_WORLDVIEW_SNAPSHOT_KEYS = [
  "toonstudio:reverse-worldview-report:default",
  "toonstudio:reverse-worldview-snapshot",
  "toonstudio:reverse-worldview:latest",
  "toonstudio:reverse-worldview-report",
] as const;

export interface StoryboardStepContextDeps {
  readonly listLocations?: () => Promise<readonly RecurringLocationRecord[]>;
  readonly listPosePresets?: () => Promise<readonly UserPosePresetRecord[]>;
  readonly listAssets?: () => Promise<readonly StudioAsset[]>;
  readonly listSerialMetadata?: () => Promise<readonly SerialReverseAssetMetadata[]>;
  readonly serialMetadataLookup?: (idOrHash: string) => SerialReverseAssetMetadata | null;
  readonly loadWorldviewCharacters?: () => readonly StoryboardWorldviewCharacterHint[];
  readonly localStorage?: Storage | null;
  readonly idFactory?: () => string;
}

export interface StoryboardAssemblyPreviewData {
  readonly kind: "storyboard-assembly-preview";
  readonly mode: StoryboardAssemblyMode;
  readonly addedFrameCount: number;
  readonly matchedLocationCount: number;
  readonly matchedPoseCount: number;
  readonly addedBubbleCount: number;
  readonly rightsTrackedImageCount: number;
  readonly cutPreviews: readonly StoryboardCutPreview[];
}

export interface StoryboardAssemblyExecutionData {
  readonly kind: "storyboard-assembly-result";
  readonly mode: StoryboardAssemblyMode;
  readonly assembly: AssembleStoryboardCanvasResult;
}

export interface StagedAgentAssembledPagePayload {
  readonly schema: "toonstudio.agent-assembled-page";
  readonly version: 1;
  readonly stagedAt: string;
  readonly restored?: boolean;
  readonly page: PageState;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createFallbackStoryboardBasePage(canvasWidth = 720): PageState {
  return {
    id: "agent-storyboard-page",
    elements: [],
    bg: "#ffffff",
    bgGrad: null,
    canvasW: Math.max(320, Math.round(canvasWidth)),
    canvasH: 1080,
    name: "콘티 조립 페이지",
  };
}

function extractCharactersFromSnapshotObject(parsed: unknown): StoryboardWorldviewCharacterHint[] {
  if (!isRecord(parsed)) return [];
  const results: StoryboardWorldviewCharacterHint[] = [];
  const seen = new Set<string>();

  const voiceFingerprints = Array.isArray(parsed.voiceFingerprints) ? parsed.voiceFingerprints : [];
  for (const item of voiceFingerprints) {
    if (!isRecord(item) || typeof item.characterName !== "string") continue;
    const name = item.characterName.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const dominantRegister = typeof item.dominantRegister === "string" ? item.dominantRegister.trim() : undefined;
    results.push({ name, ...(dominantRegister ? { dominantRegister } : {}) });
  }

  const candidateLists = [
    Array.isArray(parsed.worldviewCharacters) ? parsed.worldviewCharacters : [],
    Array.isArray(parsed.characters) ? parsed.characters : [],
  ];
  for (const list of candidateLists) {
    for (const item of list) {
      if (!isRecord(item) || typeof item.name !== "string") continue;
      const name = item.name.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const dominantRegister = typeof item.dominantRegister === "string" ? item.dominantRegister.trim() : undefined;
      results.push({ name, ...(dominantRegister ? { dominantRegister } : {}) });
    }
  }

  return results;
}

/**
 * localStorage에 저장된 역세계관 스냅샷에서 등장인물·말투 힌트를 안전하게 읽어 온다.
 * 테스트·SSR·손상 JSON 환경에서는 예외를 던지지 않고 빈 배열로 폴백한다.
 */
export function readSavedReverseWorldviewCharacters(
  storage?: Storage | null,
): readonly StoryboardWorldviewCharacterHint[] {
  let target: Storage | null = storage ?? null;
  if (!target) {
    try {
      target = typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null;
    } catch {
      return [];
    }
  }
  if (!target) return [];

  const keysToCheck: string[] = [...REVERSE_WORLDVIEW_SNAPSHOT_KEYS];
  try {
    for (let index = 0; index < target.length; index += 1) {
      const key = target.key(index);
      if (key && key.startsWith("toonstudio:reverse-worldview") && !keysToCheck.includes(key)) {
        keysToCheck.push(key);
      }
    }
  } catch {
    // 저장소 키 열거가 제한된 환경이면 정적 키 목록만 점검한다.
  }

  for (const key of keysToCheck) {
    let raw: string | null;
    try {
      raw = target.getItem(key);
    } catch {
      return [];
    }
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      const characters = extractCharactersFromSnapshotObject(parsed);
      if (characters.length > 0) return characters;
    } catch {
      continue;
    }
  }

  return [];
}

async function loadDefaultLocations(): Promise<readonly RecurringLocationRecord[]> {
  try {
    const mod = await import("../../reverse-kit/recurring-location-bank-store");
    return await mod.listRecurringLocations();
  } catch {
    return [];
  }
}

async function loadDefaultPosePresets(): Promise<readonly UserPosePresetRecord[]> {
  try {
    const mod = await import("../../reverse-kit/user-pose-preset-store");
    return await mod.listUserPosePresets();
  } catch {
    return [];
  }
}

async function loadDefaultAssets(): Promise<readonly StudioAsset[]> {
  try {
    const mod = await import("../../assets/asset-library");
    if (typeof mod.listAssetsReadOnly === "function") {
      return await mod.listAssetsReadOnly();
    }
    return await mod.listAssets();
  } catch {
    return [];
  }
}

async function loadDefaultSerialMetadata(): Promise<{
  readonly records: readonly SerialReverseAssetMetadata[];
  readonly peek: (idOrHash: string) => SerialReverseAssetMetadata | null;
}> {
  try {
    const mod = await import("../../assets/serial-reverse-asset-store");
    const records = await mod.listSerialReverseAssetMetadata().catch(() => [] as const);
    return { records, peek: mod.peekSerialReverseAssetMetadata };
  } catch {
    return { records: [], peek: () => null };
  }
}

async function loadDefaultScenarioCodec(): Promise<StoryboardScenarioCodec | undefined> {
  try {
    return await import("../../workspace/scenario-scenes");
  } catch {
    return undefined;
  }
}

async function loadLocalStoryboardContext(deps: StoryboardStepContextDeps = {}) {
  const [locations, posePresets, assets, serialBundle, scenarioCodec] = await Promise.all([
    deps.listLocations ? deps.listLocations().catch(() => [] as const) : loadDefaultLocations(),
    deps.listPosePresets ? deps.listPosePresets().catch(() => [] as const) : loadDefaultPosePresets(),
    deps.listAssets ? deps.listAssets().catch(() => [] as const) : loadDefaultAssets(),
    deps.listSerialMetadata
      ? deps.listSerialMetadata()
          .then((records) => ({ records, peek: () => null as SerialReverseAssetMetadata | null }))
          .catch(() => ({ records: [] as const, peek: () => null as SerialReverseAssetMetadata | null }))
      : loadDefaultSerialMetadata(),
    loadDefaultScenarioCodec(),
  ]);

  const byKey = new Map<string, SerialReverseAssetMetadata>();
  for (const record of serialBundle.records) {
    byKey.set(record.assetId, record);
    byKey.set(record.contentHash, record);
  }

  const serialMetadataLookup = (idOrHash: string): SerialReverseAssetMetadata | null => {
    const injected = deps.serialMetadataLookup?.(idOrHash);
    if (injected) return injected;
    return byKey.get(idOrHash) ?? serialBundle.peek(idOrHash);
  };

  const worldviewCharacters = deps.loadWorldviewCharacters
    ? deps.loadWorldviewCharacters()
    : readSavedReverseWorldviewCharacters(deps.localStorage);

  return {
    locations,
    posePresets,
    assets,
    serialMetadataLookup,
    worldviewCharacters,
    scenarioCodec,
    idFactory: deps.idFactory,
  };
}

/**
 * `studio.local.assemble_storyboard_cuts` 로컬 도구 실행기.
 * `dryRun: true`에서는 비파괴 미리보기와 diffLines만 반환하고,
 * 명시 승인 후 `dryRun: false`에서만 적용용 `AssembleStoryboardCanvasResult`를 반환한다.
 */
export async function executeLocalStoryboardAssemblyStep(input: {
  readonly args: Record<string, unknown>;
  readonly dryRun: boolean;
  readonly activePage?: PageState | null;
  readonly contextDeps?: StoryboardStepContextDeps;
}): Promise<StudioAgentTransportResponse> {
  const scriptText = typeof input.args.scriptText === "string" ? input.args.scriptText.trim() : "";
  if (!scriptText) {
    return {
      ok: false,
      code: "empty_script",
      messageKo: "조립할 장면 대본이나 초안 텍스트가 비어 있어요.",
    };
  }

  const mode: StoryboardAssemblyMode = input.args.mode === "replace" ? "replace" : "append";
  const requestedWidth = typeof input.args.canvasWidth === "number" && Number.isFinite(input.args.canvasWidth)
    ? input.args.canvasWidth
    : undefined;
  const sceneCountHint = typeof input.args.sceneCountHint === "number" && Number.isFinite(input.args.sceneCountHint)
    ? input.args.sceneCountHint
    : undefined;
  const basePage = input.activePage ?? createFallbackStoryboardBasePage(requestedWidth ?? 720);
  const context = await loadLocalStoryboardContext(input.contextDeps);

  const assembly = assembleStoryboardCanvas({
    scriptText,
    basePage,
    mode,
    canvasWidth: requestedWidth ?? basePage.canvasW ?? 720,
    sceneCountHint,
    locations: context.locations,
    posePresets: context.posePresets,
    assets: context.assets,
    serialMetadataLookup: context.serialMetadataLookup,
    worldviewCharacters: context.worldviewCharacters,
    scenarioCodec: context.scenarioCodec,
    idFactory: context.idFactory,
  });

  if (input.dryRun) {
    const preview: StoryboardAssemblyPreviewData = {
      kind: "storyboard-assembly-preview",
      mode,
      addedFrameCount: assembly.addedFrameCount,
      matchedLocationCount: assembly.matchedLocationCount,
      matchedPoseCount: assembly.matchedPoseCount,
      addedBubbleCount: assembly.addedBubbleCount,
      rightsTrackedImageCount: assembly.rightsTrackedImageCount,
      cutPreviews: assembly.cutPreviews,
    };
    return {
      ok: true,
      summaryKo: `콘티 ${assembly.addedFrameCount}컷 미리보기 완료(${mode === "replace" ? "교체" : "이어 붙이기"}) · 배경 ${assembly.matchedLocationCount}컷 · 포즈 ${assembly.matchedPoseCount}컷 · 말풍선 ${assembly.addedBubbleCount}개 (₩0 기기 안)`,
      diffLines: assembly.diffLines,
      output: preview,
      estimatedCredits: 0,
      externalCharCount: 0,
    };
  }

  const executionData: StoryboardAssemblyExecutionData = {
    kind: "storyboard-assembly-result",
    mode,
    assembly,
  };
  return {
    ok: true,
    summaryKo: `콘티 ${assembly.addedFrameCount}컷 조립을 완료했어요 · 말풍선 ${assembly.addedBubbleCount}개 · 배경 ${assembly.matchedLocationCount}컷 · 포즈 ${assembly.matchedPoseCount}컷 · 원클릭 되돌리기 준비됨`,
    diffLines: assembly.diffLines,
    output: executionData,
    estimatedCredits: 0,
    externalCharCount: 0,
  };
}

export function extractStoryboardPreview(value: unknown): StoryboardAssemblyPreviewData | null {
  if (!isRecord(value) || value.kind !== "storyboard-assembly-preview") return null;
  if (!Array.isArray(value.cutPreviews)) return null;
  return value as unknown as StoryboardAssemblyPreviewData;
}

export function extractStoryboardResult(value: unknown): AssembleStoryboardCanvasResult | null {
  if (!isRecord(value) || value.kind !== "storyboard-assembly-result") return null;
  if (!isRecord(value.assembly) || !isRecord(value.assembly.nextPage) || !isRecord(value.assembly.previousPageSnapshot)) {
    return null;
  }
  return value.assembly as unknown as AssembleStoryboardCanvasResult;
}

export function appendStoryboardAssemblyStep(
  plan: StudioAgentPlan,
  input: {
    readonly scriptText: string;
    readonly mode?: StoryboardAssemblyMode;
    readonly canvasWidth?: number;
    readonly sceneCountHint?: number;
    readonly now?: () => string;
  },
): StudioAgentPlan {
  const scriptText = (input.scriptText.trim() || plan.prompt.trim()).slice(0, 12_000);
  if (!scriptText) return plan;
  const mode: StoryboardAssemblyMode = input.mode ?? "append";
  const step = createAgentPlanStep({
    toolName: "studio.local.assemble_storyboard_cuts",
    args: {
      scriptText,
      mode,
      ...(typeof input.canvasWidth === "number" ? { canvasWidth: Math.round(input.canvasWidth) } : {}),
      ...(typeof input.sceneCountHint === "number" ? { sceneCountHint: Math.round(input.sceneCountHint) } : {}),
    },
  });
  return {
    ...plan,
    steps: [...plan.steps, step],
    phase: "awaiting-approval",
    noticeKo: "초안 → 캔버스 콘티 조립 단계를 추가했어요. 먼저 미리보기로 컷 구성을 확인해 주세요.",
    updatedAt: (input.now ?? (() => new Date().toISOString()))(),
  };
}

export function updateStoryboardStepMode(
  plan: StudioAgentPlan,
  stepId: string,
  mode: StoryboardAssemblyMode,
  now?: () => string,
): StudioAgentPlan {
  return {
    ...plan,
    steps: plan.steps.map((step) =>
      step.id === stepId && step.toolName === "studio.local.assemble_storyboard_cuts"
        ? {
            ...step,
            args: { ...step.args, mode },
            status: "pending",
            dryRunPreview: null,
            resultSummaryKo: null,
            errorCode: null,
          }
        : step,
    ),
    phase: "awaiting-approval",
    noticeKo: mode === "replace"
      ? "적용 방식을 현재 페이지 교체로 바꿨어요. 실행 전 미리보기를 다시 확인해 주세요."
      : "적용 방식을 현재 페이지 아래 이어 붙이기로 바꿨어요. 실행 전 미리보기를 다시 확인해 주세요.",
    updatedAt: (now ?? (() => new Date().toISOString()))(),
  };
}

export function stageAssembledPageInSessionStorage(
  page: PageState,
  options: { readonly storage?: Storage | null; readonly restored?: boolean; readonly now?: () => string } = {},
): boolean {
  let target: Storage | null = options.storage ?? null;
  if (!target) {
    try {
      target = typeof globalThis.sessionStorage !== "undefined" ? globalThis.sessionStorage : null;
    } catch {
      return false;
    }
  }
  if (!target) return false;
  const payload: StagedAgentAssembledPagePayload = {
    schema: "toonstudio.agent-assembled-page",
    version: 1,
    stagedAt: (options.now ?? (() => new Date().toISOString()))(),
    ...(options.restored ? { restored: true } : {}),
    page,
  };
  try {
    target.setItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}
