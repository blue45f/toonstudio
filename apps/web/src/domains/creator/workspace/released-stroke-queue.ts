/**
 * 뗀 픽셀 획을 그은 차례대로 끝까지 저장하는 줄.
 *
 * 픽셀 획 하나를 문서에 넣으려면 그림 전체를 PNG로 만들어야 해서 만화 한 쪽 크기면 몇 백 밀리초가 걸린다. 그동안 도구를
 * 끄거나 앞 획을 중단하면 빠르게 이어 그은 획이 사라진다. 그래서 도구는 켜 둔 채 뗀 획을 줄 세우고, 앞 획이 문서에
 * 들어간 뒤에 다음 획을 시작한다. 한 획의 실패가 다음 획을 막지 않는다.
 */

/**
 * 획 하나를 저장한다. 끝나야 다음 획을 시작한다.
 *
 * 문서에 넣은 순간 `entered` 를 부른다. 그 뒤로는 화면이 다시 그려지기를 기다리는 중이어도 저장 중인 획이 아니라서, 되돌리기가
 * 문서의 실행 취소로 간다.
 */
export type SaveReleasedStroke = (signal: AbortSignal, entered: () => void) => Promise<void>;

export interface ReleasedStrokeQueue<Tool extends string = string> {
  /**
   * 줄 끝에 넣는다. 저장이 끝나거나 취소되면 풀리고, 저장이 실패하면 거절된다.
   * onCancel 은 취소하는 순간 부른다. 앞 획이 저장되기를 기다리지 않고 화면을 되돌릴 수 있다.
   */
  readonly add: (tool: Tool, save: SaveReleasedStroke, onCancel?: () => void) => Promise<void>;
  /** 아직 문서에 들어가지 않은 획 가운데 가장 늦게 뗀 것을 취소한다(되돌리기). 없으면 false. */
  readonly cancelLatest: () => boolean;
  readonly cancelAll: () => void;
  /** 아직 문서에 들어가지 않은 획의 수(취소한 것은 빼고). */
  readonly size: () => number;
}

interface ReleasedStroke<Tool extends string> {
  readonly tool: Tool;
  readonly controller: AbortController;
  readonly onCancel?: () => void;
}

export function createReleasedStrokeQueue<Tool extends string = string>(options: {
  /** 그 도구의 획이 줄에 남아 있는 동안 true. */
  readonly onSavingChange?: (tool: Tool, saving: boolean) => void;
} = {}): ReleasedStrokeQueue<Tool> {
  const waiting: ReleasedStroke<Tool>[] = [];
  let tail: Promise<unknown> = Promise.resolve();

  const countOf = (tool: Tool) => waiting.filter((stroke) => stroke.tool === tool).length;
  const leave = (stroke: ReleasedStroke<Tool>): void => {
    const index = waiting.indexOf(stroke);
    if (index < 0) return;
    waiting.splice(index, 1);
    if (countOf(stroke.tool) === 0) options.onSavingChange?.(stroke.tool, false);
  };
  const cancel = (stroke: ReleasedStroke<Tool>): void => {
    stroke.controller.abort();
    leave(stroke);
    stroke.onCancel?.();
  };

  return {
    add(tool, save, onCancel) {
      const stroke: ReleasedStroke<Tool> = { tool, controller: new AbortController(), onCancel };
      waiting.push(stroke);
      if (countOf(tool) === 1) options.onSavingChange?.(tool, true);
      const saved = tail.then(async () => {
        if (stroke.controller.signal.aborted) return;
        try {
          await save(stroke.controller.signal, () => leave(stroke));
        } finally {
          leave(stroke);
        }
      });
      tail = saved.catch(() => undefined);
      return saved;
    },
    cancelLatest() {
      const latest = waiting.at(-1);
      if (!latest) return false;
      cancel(latest);
      return true;
    },
    cancelAll() {
      for (const stroke of [...waiting]) cancel(stroke);
    },
    size: () => waiting.length,
  };
}
