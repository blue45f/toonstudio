/** 뗀 픽셀 리터치 획(문지르기·닷지/번·혼색)을 문서에 넣는다. */
import { loadStudioPixelEditBrushRuntime } from "../project/page-editor-runtime-loaders";

import type { El, ImageEl } from "../studio-element-model";
import type { SelPoint } from "../studio-selection-tools";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { ReleasedStrokeQueue } from "../workspace/released-stroke-queue";
import type { RetouchStrokeSettings, RetouchStrokeToolId } from "../workspace/retouch-stroke-tools";
import type { StudioRetouchDrawing } from "./studio-host-retouch-live";

export type RetouchImageElement = ImageEl & El;

/** 뗀 획을 같은 줄에 세우는 도구. 모두 고른 그림의 픽셀을 바꾸므로 한 줄에서 차례를 지킨다. */
export type StudioReleasedStrokeTool = RetouchStrokeToolId | "liquify";

export interface ReleasedRetouchStrokeHost {
  /** 지금 문서의 요소. 앞 획이 들어간 뒤의 것을 읽어야 하므로 값이 아니라 ref 로 받는다. */
  readonly elementsRef: { readonly current: readonly El[] };
  readonly captureTicket: () => StudioEditorMutationTicket;
  readonly canApply: (ticket: StudioEditorMutationTicket) => boolean;
  /** 지금 문서에서 이 요소의 내용을 바꿀 수 없는지. */
  readonly isLocked: (elementId: string) => boolean;
  /** 요소의 그림을 바꾼다. 지금 문서의 요소 목록 위에서 바꿔야 한다. */
  readonly commit: (target: RetouchImageElement, src: string) => boolean;
}

/** 그리는 사이 그림이 계속 바뀌면 이만큼만 다시 그린다. */
const RENDER_ATTEMPTS = 3;
const SHOWN_POLL_MS = 4;
const SHOWN_POLL_LIMIT = 250;

function readImage(host: ReleasedRetouchStrokeHost, elementId: string): RetouchImageElement | null {
  const element = host.elementsRef.current.find((candidate) => candidate.id === elementId);
  return element?.type === "image" ? element : null;
}

/** 다음 획이 이 획의 결과를 읽을 수 있도록, 문서가 새 요소 목록으로 다시 그려질 때까지 기다린다. */
export async function untilStudioElementsRendered(
  elementsRef: ReleasedRetouchStrokeHost["elementsRef"],
  before: readonly El[],
): Promise<void> {
  for (let poll = 0; poll < SHOWN_POLL_LIMIT && elementsRef.current === before; poll += 1) {
    await new Promise((resolve) => { setTimeout(resolve, SHOWN_POLL_MS); });
  }
}

/**
 * 앞 획이 모두 들어간 뒤 차례대로 부른다(`released-stroke-queue`).
 *
 * render 는 받은 요소의 그림 위에 획을 그린 새 그림(data URL)을 돌려준다. 바뀐 것이 없으면 받은 src 를 그대로 돌려준다.
 *
 * 획의 결과는 이 그림의 픽셀에만 달려 있다. 그리는 사이 문서의 다른 곳이 바뀐 것은 상관하지 않고, 이 그림이 바뀌었으면
 * 바뀐 그림 위에 다시 그린다.
 */
export async function saveReleasedRetouchStroke({ elementId, signal, host, render }: {
  readonly elementId: string;
  readonly signal: AbortSignal;
  readonly host: ReleasedRetouchStrokeHost;
  readonly render: (target: RetouchImageElement, signal: AbortSignal) => Promise<string>;
}): Promise<void> {
  const ticket = host.captureTicket();
  for (let attempt = 0; attempt < RENDER_ATTEMPTS; attempt += 1) {
    const target = readImage(host, elementId);
    if (!target || host.isLocked(elementId)) return;
    const src = await render(target, signal);
    if (signal.aborted || src === target.src) return;
    if (!host.canApply({ ...ticket, documentGeneration: host.captureTicket().documentGeneration })) return;
    if (host.isLocked(elementId)) return;
    if (readImage(host, elementId)?.src !== target.src) continue;
    const before = host.elementsRef.current;
    if (host.commit(target, src)) await untilStudioElementsRendered(host.elementsRef, before);
    return;
  }
}

/**
 * 획을 줄에 넣고, 문서에 들어가거나 취소될 때까지 기다린다.
 *
 * 긋는 동안 화면에 보였으면(drawing) 그 그림을 그대로 저장한다. 그 사이 문서의 그림이 달라졌으면 보이던 것을 거두고 지금 그림
 * 위에 처음부터 그린다.
 */
export async function releaseStudioRetouchStroke({ settings, elementId, points, drawing, queue, host, report, failedMessage }: {
  readonly settings: RetouchStrokeSettings;
  readonly elementId: string;
  readonly points: readonly SelPoint[];
  readonly drawing: StudioRetouchDrawing | null;
  readonly queue: ReleasedStrokeQueue<StudioReleasedStrokeTool>;
  readonly host: ReleasedRetouchStrokeHost;
  /** 저장이 끝나면 null, 실패하면 안내할 말. */
  readonly report: (error: string | null) => void;
  readonly failedMessage: string;
}): Promise<void> {
  const runtime = loadStudioPixelEditBrushRuntime();
  // 섞는 방식과 질감은 지금 고른 것으로 굳힌다. 보이던 획은 펜을 댈 때 굳힌 것을 쓴다.
  const tool = drawing ? drawing.tool : runtime.then(({ holdRetouchTool }) => holdRetouchTool(settings));
  let showing = drawing;
  const stopShowing = () => { showing?.dropped(); showing = null; };
  try {
    await queue.add(settings.tool, (signal, entered) => saveReleasedRetouchStroke({
      elementId,
      signal,
      host: {
        ...host,
        commit(target, src) {
          showing?.beforeCommit();
          if (!host.commit(target, src)) return false;
          entered();
          showing?.committed(src);
          showing?.done();
          showing = null;
          return true;
        },
      },
      async render(target) {
        const shown = await showing?.on(target.src);
        if (shown?.status === "unchanged") { showing?.done(); showing = null; return target.src; }
        const { encodeStudioRetouchCanvasPng } = await runtime;
        if (shown?.status === "drawn") return encodeStudioRetouchCanvasPng(shown.canvas, { signal });
        stopShowing();
        return (await tool).render(target, points, signal);
      },
    }), stopShowing);
    stopShowing();
    report(null);
  } catch (error) {
    stopShowing();
    if (error instanceof Error && error.name === "AbortError") return;
    console.error("Failed to save a retouch stroke:", error);
    report(error instanceof Error ? error.message : failedMessage);
  }
}
