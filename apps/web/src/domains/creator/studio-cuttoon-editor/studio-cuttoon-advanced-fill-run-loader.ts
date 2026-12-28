import { createStudioIntentLazyLoader } from "../workspace/intent-lazy-loader";

// 고급 채우기·올가미 채우기·ColorDrop 실행 어댑터는 채우기 실행 시점에만 불러온다.
const loader = createStudioIntentLazyLoader(() => import("./studio-cuttoon-advanced-fill-run"));
export const loadStudioAdvancedFillRun = loader.load;

export interface StudioAdvancedFillIntentGuard {
  readonly isCurrent: () => boolean;
  readonly isSameRun: () => boolean;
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
  return {
    isSameRun,
    isCurrent: () => isSameRun() && host.canApplyStudioMutation(ticket)
      && host.pagesHiRef.current === history && host.activeElementsRef.current === elements,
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
