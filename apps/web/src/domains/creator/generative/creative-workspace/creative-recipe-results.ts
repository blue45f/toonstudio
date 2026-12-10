import {
  CREATIVE_RECIPE_LIMITS, CreativeRecipeError, creativeRecipeImageUsage,
  type CreativeRecipeImageFootprint, type CreativeRecipeRetention, type CreativeRecipeStep,
} from "./creative-recipes";

export type CreativeRecipeResultOwner = { readonly kind: "account"; readonly id: string } | { readonly kind: "guest"; readonly epoch: number };
export interface CreativeRecipeResultScope { readonly owner: CreativeRecipeResultOwner; readonly projectId: string }
export interface CreativeRecipeRetainedStep extends CreativeRecipeStep {
  readonly runId: number; readonly runName: string; readonly owner: CreativeRecipeResultOwner; readonly projectId: string;
}
export const CREATIVE_RECIPE_RESULT_LIMITS = Object.freeze({ scopes: 8, steps: 256, globalSteps: 512, globalPixels: 32 * 1024 * 1024, globalCharacters: 64 * 1024 * 1024 });
const EMPTY: readonly CreativeRecipeRetainedStep[] = Object.freeze([]);
interface Entry { readonly scope: CreativeRecipeResultScope; steps: readonly CreativeRecipeRetainedStep[]; expired: boolean }

export function sameCreativeRecipeResultOwner(left: CreativeRecipeResultOwner, right: CreativeRecipeResultOwner): boolean {
  return left.kind === "account" ? right.kind === "account" && left.id === right.id : right.kind === "guest" && left.epoch === right.epoch;
}
function scopeKey(scope: CreativeRecipeResultScope): string {
  if (!scope.projectId || scope.projectId.length > 160 || (scope.owner.kind === "account" ? !scope.owner.id || scope.owner.id.length > 160 : !Number.isSafeInteger(scope.owner.epoch) || scope.owner.epoch < 0)) throw new CreativeRecipeError("invalid-asset");
  return JSON.stringify([scope.owner.kind, scope.owner.kind === "account" ? scope.owner.id : scope.owner.epoch, scope.projectId]);
}
function images(steps: readonly CreativeRecipeStep[]): CreativeRecipeImageFootprint[] {
  return steps.flatMap((step) => [step.image, step.candidate].filter((image): image is NonNullable<typeof image> => image !== undefined));
}
function listenBeforeUnload(handler: (event: BeforeUnloadEvent) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("beforeunload", handler);
  return () => window.removeEventListener("beforeunload", handler);
}

/** 같은 문서의 계정·프로젝트 이동을 보호하는 한시적 메모리다. 영구 저장·자동 생성 권한은 없다. */
export function createCreativeRecipeResultBuffer(dependencies: { readonly listenBeforeUnload?: typeof listenBeforeUnload } = {}) {
  const entries = new Map<string, Entry>(); const listeners = new Set<() => void>();
  let version = 0; let sequence = 0; let active: { key: string; token: symbol } | undefined;
  let stopBeforeUnload: (() => void) | undefined;
  const allSteps = () => [...entries.values()].flatMap((entry) => entry.steps);
  const notify = () => {
    const hasImages = allSteps().some((step) => step.image || step.candidate);
    if (hasImages && !stopBeforeUnload) stopBeforeUnload = (dependencies.listenBeforeUnload ?? listenBeforeUnload)((event) => { event.preventDefault(); event.returnValue = ""; });
    if (!hasImages && stopBeforeUnload) { stopBeforeUnload(); stopBeforeUnload = undefined; }
    version += 1; for (const listener of listeners) listener();
  };
  const capacity = (scope: CreativeRecipeResultScope, plannedSteps: number): CreativeRecipeRetention => {
    if (active) throw new CreativeRecipeError("run-active");
    const key = scopeKey(scope); const entry = entries.get(key); const retained = entry?.steps ?? EMPTY; const every = allSteps();
    if (!Number.isSafeInteger(plannedSteps) || plannedSteps < 0
      || retained.length + plannedSteps > CREATIVE_RECIPE_RESULT_LIMITS.steps || every.length + plannedSteps > CREATIVE_RECIPE_RESULT_LIMITS.globalSteps
      || (!entry && entries.size >= CREATIVE_RECIPE_RESULT_LIMITS.scopes)) throw new CreativeRecipeError("budget");
    const own = creativeRecipeImageUsage(images(retained)); const total = creativeRecipeImageUsage(images(every));
    const limits = {
      characters: Math.min(CREATIVE_RECIPE_LIMITS.retainedCharacters, CREATIVE_RECIPE_RESULT_LIMITS.globalCharacters - total.characters + own.characters),
      pixels: Math.min(CREATIVE_RECIPE_LIMITS.retainedPixels, CREATIVE_RECIPE_RESULT_LIMITS.globalPixels - total.pixels + own.pixels),
    };
    if (own.characters > limits.characters || own.pixels > limits.pixels) throw new CreativeRecipeError("budget");
    return { retainedCharacters: own.characters, retainedPixels: own.pixels, retainedImages: own.images, retainedLimits: limits };
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getVersion() { return version; },
    read(scope: CreativeRecipeResultScope): readonly CreativeRecipeRetainedStep[] { return entries.get(scopeKey(scope))?.steps ?? EMPTY; },
    capacity,
    isRunning(scope?: CreativeRecipeResultScope): boolean { return Boolean(active && (!scope || active.key === scopeKey(scope))); },
    begin(scope: CreativeRecipeResultScope, runName: string, plannedSteps: number) {
      const retention = capacity(scope, plannedSteps); const key = scopeKey(scope);
      if (plannedSteps < 1) throw new CreativeRecipeError("budget");
      const entry = entries.get(key) ?? { scope: Object.freeze({ owner: Object.freeze({ ...scope.owner }), projectId: scope.projectId }), steps: EMPTY, expired: false };
      entries.set(key, entry);
      const token = Symbol("creative-recipe-run"); active = { key, token }; const runId = ++sequence;
      let received = 0; notify();
      return {
        retention,
        remember(step: CreativeRecipeStep) {
          if (active?.token !== token || received >= plannedSteps) throw new CreativeRecipeError("budget");
          received += 1;
          const canonical = new Map(images(allSteps()).map((image) => [image.dataUrl, image.dataUrl]));
          const image = step.image ? Object.freeze({ ...step.image, dataUrl: canonical.get(step.image.dataUrl) ?? step.image.dataUrl }) : undefined;
          const candidate = step.candidate ? Object.freeze({ ...step.candidate, dataUrl: image?.dataUrl === step.candidate.dataUrl ? image.dataUrl : canonical.get(step.candidate.dataUrl) ?? step.candidate.dataUrl,
            ...(step.candidate.comparison ? { comparison: Object.freeze({ ...step.candidate.comparison }) } : {}),
          }) : undefined;
          entry.steps = Object.freeze([...entry.steps, Object.freeze({ ...step, ...(image ? { image } : {}), ...(candidate ? { candidate } : {}), runId, runName, owner: entry.scope.owner, projectId: entry.scope.projectId })]);
          notify();
        },
        release() {
          if (active?.token !== token) return;
          active = undefined;
          if (!entry.steps.length || entry.expired) entries.delete(key);
          notify();
        },
      };
    },
    /** 현재 화면은 자기 범위만 비운다. 진행 중인 응답의 예약은 화면 제거·정리로 해제하지 않는다. */
    clearInactive(scope?: CreativeRecipeResultScope): void {
      const selected = scope ? scopeKey(scope) : undefined; let changed = false;
      for (const key of entries.keys()) if (key !== active?.key && (selected === undefined || key === selected)) { entries.delete(key); changed = true; }
      if (changed) notify();
    },
    expireGuests(current: CreativeRecipeResultOwner): void {
      let changed = false;
      for (const [key, entry] of entries) {
        if (entry.scope.owner.kind !== "guest" || sameCreativeRecipeResultOwner(entry.scope.owner, current)) continue;
        if (key === active?.key) entry.expired = true;
        else { entries.delete(key); changed = true; }
      }
      if (changed) notify();
    },
  };
}

// 한 요청만 진행하므로 이미 수신한 과대 원본의 초과분은 기존 생성 검증 상한의 한 장으로 제한된다.
// 다음 실행은 실제 누적 픽셀·문자 예산을 통과해야 하며, 정상 결과를 자동으로 축출하지 않는다.
export const creativeRecipeResults = createCreativeRecipeResultBuffer();
