/**
 * 그리는 획의 라이브 그림(`studio-wet-live-host.ts`)으로 가는 입구.
 *
 * 진행기는 젖은 붓을 고르거나 처음 그을 때 내려받는다. 준비되기 전과 준비하지 못했을 때는 기본 워시를 그린다. 준비가
 * 끝나면 기다리던 렌더에 한 번 알리고, 그 뒤로는 렌더가 부르는 즉시 그림을 돌려준다.
 */

import type { StudioWetLiveDraft, StudioWetLiveStroke, StudioWetLiveViewer } from "./studio-wet-live-host";
import type { StudioWetPaperCanvasBake } from "./studio-wet-paper-host";

type LiveHost = typeof import("./studio-wet-live-host");

let host: LiveHost | null = null;
let preparing: Promise<boolean> | null = null;
let failed = false;
/** 준비를 기다리는 렌더와 그 알림. */
const waiting = new Map<string, () => void>();

async function prepare(): Promise<boolean> {
  try {
    const module = await import("./studio-wet-live-host");
    await module.prewarmStudioWetLiveHost();
    host = module;
  } catch {
    // 청크를 받지 못했다. 그리기는 기본 워시와 정착 굽기로 계속된다.
    failed = true;
    waiting.clear();
    return false;
  }
  const notices = [...waiting.values()];
  waiting.clear();
  for (const notify of notices) notify();
  return true;
}

/** 젖은 붓을 고를 때 미리 준비한다. 준비하지 못하면 false 이고, 다시 시도하지 않는다. */
export function prewarmStudioWetLive(): Promise<boolean> {
  return (preparing ??= prepare());
}

/** 초안 렌더. 아직 준비되지 않았으면 null 이고, 준비되면 `viewer.onChange`를 한 번 부른다. */
export function drawStudioWetLive(draft: StudioWetLiveDraft, viewer: StudioWetLiveViewer): StudioWetPaperCanvasBake | null {
  if (host) return host.drawStudioWetLiveStroke(draft, viewer);
  if (!failed) {
    waiting.set(viewer.id, viewer.onChange);
    void prewarmStudioWetLive();
  }
  return null;
}

/** 커밋된 획의 렌더. 그리던 라이브 그림이 있으면 그것을, 없으면 정착 굽기의 그림(`final`)을 돌려준다. */
export function settleStudioWetLive(
  stroke: StudioWetLiveStroke,
  final: StudioWetPaperCanvasBake | null,
  viewer: StudioWetLiveViewer,
): StudioWetPaperCanvasBake | null {
  return host ? host.settleStudioWetLiveStroke(stroke, final, viewer) : final;
}

/** 커밋됐지만 아직 라이브 그림을 쓰는 획이 있는가. */
export function studioWetLiveSettling(): boolean {
  return host !== null && host.studioWetLiveHostStats().settling > 0;
}

/** 커밋된 획의 라이브 그림을 바로 끝내고 최종 그림을 쓰게 한다. */
export function finishStudioWetLive(): void {
  host?.finishStudioWetLiveStrokes();
}

/** 렌더 인스턴스(와 그 대칭 변형)가 떠났다. */
export function releaseStudioWetLive(prefix: string): void {
  for (const id of waiting.keys()) if (id === prefix || id.startsWith(`${prefix}#`)) waiting.delete(id);
  host?.releaseStudioWetLiveViewers(prefix);
}

/** 시험 격리: 받아 둔 진행기와 세션을 처음 상태로 되돌린다. */
export function resetStudioWetLiveForTests(): void {
  host?.resetStudioWetLiveHostForTests();
  host = null;
  preparing = null;
  failed = false;
  waiting.clear();
}
