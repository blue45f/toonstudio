import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n-core";
import { loadStudioPageVectorOps } from "./studio-page-vector-ops-loader";

import type {
  StudioPageVectorOps,
  StudioPageVectorOpsContext,
} from "../studio-page-vector-ops";

type StudioPageVectorOpsModule = Awaited<ReturnType<typeof loadStudioPageVectorOps>>;

/** 진행 표시와 실행 번호를 함께 쓰는 명령 묶음. 도형 결합 두 명령은 한 묶음이다. */
interface StudioVectorCommandLane {
  readonly runIdRef: { readonly current: number };
  readonly activeRef: { readonly current: boolean };
  readonly setBusy: (busy: boolean) => void;
}

/** 한 번 받은 명령 본문. 이후 실행은 기다리지 않고 클릭한 호출 안에서 바로 넘긴다. */
let loadedVectorOps: StudioPageVectorOpsModule | null = null;

/**
 * 클릭 시점의 실행 번호·원고 세대·페이지·선택. 명령 본문은 클릭한 렌더의 ctx 값(선택 요소·
 * 타임라인 등)을 그대로 쓰므로, 본문을 받는 동안 이 값이 하나라도 바뀌면 그 ctx 로 실행하지 않는다.
 */
function captureVectorCommandIntent(ctx: StudioPageVectorOpsContext, lane: StudioVectorCommandLane): readonly unknown[] {
  const ticket = ctx.captureStudioMutationTicket(), elements = ctx.activeElementsRef.current, ids = ctx.currentCanvasSelectionIds();
  const out: unknown[] = [lane.runIdRef.current, ticket.authScopeKey, ticket.workId, ticket.accessGeneration, ticket.documentGeneration, ctx.currentPageIdRef.current, ctx.masterEditModeRef.current];
  if (ids.length === 1) {
    const id = ids[0]!; let found: unknown = id;
    for (let i = 0; i < elements.length; i += 1) if (elements[i]!.id === id) { found = elements[i]; break; }
    out.push(found);
  } else if (ids.length > 1) {
    const wanted = new Set(ids), matched = new Map<string, unknown>();
    for (let i = 0; i < elements.length; i += 1) {
      const el = elements[i]!;
      if (wanted.has(el.id) && !matched.has(el.id)) { matched.set(el.id, el); if (matched.size === wanted.size) break; }
    }
    for (let i = 0; i < ids.length; i += 1) out.push(matched.get(ids[i]!) ?? ids[i]!);
  }
  return out;
}

function isSameVectorCommandIntent(
  left: readonly unknown[],
  right: readonly unknown[],
): boolean {
  return left.length === right.length
    && left.every((value, index) => Object.is(value, right[index]));
}

/**
 * createStudioPageVectorOps 와 같은 명령 묶음을 본문 모듈 없이 만든다. 본문은 사용자가 경로
 * 정리나 도형 결합을 실행할 때 받고, 받는 동안 그 명령의 진행 표시를 켠다. 그사이 취소·페이지
 * 전환·선택이나 원고 변경이 있으면 명령을 조용히 버린다. 받지 못하면 엔진 시작 실패를 알리고,
 * 로더가 실패한 요청을 지우므로 다음 클릭이 다시 받는다. 한 번 받은 뒤에는 기존 명령과 같다.
 */
export function createDeferredStudioPageVectorOps(
  ctx: StudioPageVectorOpsContext,
): StudioPageVectorOps {
  const refinementLane: StudioVectorCommandLane = {
    runIdRef: ctx.paperVectorRefinementRunIdRef,
    activeRef: ctx.paperVectorRefinementActiveRef,
    setBusy: ctx.setPaperVectorRefinementBusy,
  };
  const pathBooleanLane: StudioVectorCommandLane = {
    runIdRef: ctx.pathBooleanRunIdRef,
    activeRef: ctx.pathBooleanActiveRef,
    setBusy: ctx.setPathBooleanBusy,
  };

  async function run(
    lane: StudioVectorCommandLane,
    command: (ops: StudioPageVectorOps) => Promise<void>,
  ): Promise<void> {
    if (loadedVectorOps) return command(loadedVectorOps.createStudioPageVectorOps(ctx));
    const intent = captureVectorCommandIntent(ctx, lane);
    lane.setBusy(true);
    let loaded: StudioPageVectorOpsModule | null = null;
    let loadFailure: unknown = null;
    try {
      loaded = await loadStudioPageVectorOps();
      loadedVectorOps = loaded;
    } catch (cause) {
      loadFailure = cause;
    }
    // 다른 실행이 이미 본문을 시작했다면 진행 표시는 그 실행이 끈다.
    if (!lane.activeRef.current) lane.setBusy(false);
    if (!isSameVectorCommandIntent(intent, captureVectorCommandIntent(ctx, lane))) return;
    if (!loaded) {
      console.error("Failed to load vector path commands:", loadFailure);
      ctx.setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.engineStartFailed", "벡터 경로 엔진을 시작하지 못했어요. 다시 시도해 주세요."));
      return;
    }
    return command(loaded.createStudioPageVectorOps(ctx));
  }

  return {
    applyPaperVectorRefinement: (operation) =>
      run(refinementLane, (ops) => ops.applyPaperVectorRefinement(operation)),
    applyPathBooleanCombine: (op) =>
      run(pathBooleanLane, (ops) => ops.applyPathBooleanCombine(op)),
    applyPathBooleanCombineSync: (op) =>
      run(pathBooleanLane, (ops) => ops.applyPathBooleanCombineSync(op)),
  };
}
