import { createStudioIntentLazyLoader } from "../workspace/intent-lazy-loader";

// 고급 채우기·올가미 채우기·ColorDrop 실행 어댑터는 채우기 실행 시점에만 불러온다.
const loader = createStudioIntentLazyLoader(() => import("./studio-cuttoon-advanced-fill-run"));
export const loadStudioAdvancedFillRun = loader.load;

export interface StudioAdvancedFillIntentGuard {
  readonly isCurrent: () => boolean;
  readonly isSameRun: () => boolean;
  readonly isSameContext: () => boolean;
}

export function captureStudioAdvancedFillIntent<T>(host: {
  readonly captureStudioMutationTicket: () => T;
  readonly canApplyStudioMutation: (ticket: T) => boolean;
  readonly pagesHiRef: { readonly current: number };
  readonly activeElementsRef: { readonly current: unknown };
  readonly advancedFillRunIdRef: { readonly current: number };
}): StudioAdvancedFillIntentGuard {
  const ticket = host.captureStudioMutationTicket();
  const history = host.pagesHiRef.current;
  const elements = host.activeElementsRef.current;
  const runId = host.advancedFillRunIdRef.current;
  const isSameRun = () => host.advancedFillRunIdRef.current === runId;
  const isSameContext = () => host.canApplyStudioMutation(ticket)
    && host.pagesHiRef.current === history && host.activeElementsRef.current === elements;
  return {
    isSameRun,
    isSameContext,
    isCurrent: () => isSameRun() && isSameContext(),
  };
}

/** A ColorDrop preview owns its refs only while its gesture and admitted run still match. */
export function captureStudioAdvancedFillPreviewOwnership(
  captureIntentGuard: () => StudioAdvancedFillIntentGuard,
  readGestureIdentity: () => unknown,
) {
  const intent = captureIntentGuard();
  const gesture = readGestureIdentity();
  let owner = intent;
  const isSameGesture = () => readGestureIdentity() === gesture;
  const isOwner = () => owner.isSameRun() && isSameGesture();
  return {
    intent: { ...intent, isCurrent: () => intent.isCurrent() && isSameGesture() },
    // The binder increments its run ID synchronously before awaiting engine work.
    adoptRun: () => { owner = captureIntentGuard(); },
    isOwner,
    canRetry: () => isOwner() && intent.isSameContext(),
  };
}

export async function runStudioAdvancedFillIntent<M>(
  intent: StudioAdvancedFillIntentGuard,
  load: () => Promise<M>,
  run: (module: M) => Promise<void>,
): Promise<void> {
  let module: M;
  try {
    module = await load();
  } catch (error) {
    if (intent.isCurrent()) throw error;
    return;
  }
  if (intent.isCurrent()) await run(module);
}
