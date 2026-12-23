/**
 * `.clip`의 클리핑 묶음을 Studio의 클리핑으로 이을 수 있는지 따라간다.
 *
 * Studio는 바로 아래로 이어진 클리핑 묶음의 맨 아래에 놓인 것 하나를 기준으로 삼고, 묶음을 CSP처럼 한 장으로 합쳐 기준의 합성 모드로 얹는다. 기준은 요소 하나이거나
 * 합성 폴더 하나다. 그래서 기준에서 그런 것이 하나만 나왔고 그 위에 클리핑된 것만 쌓였을 때 잇는다. 이은 레이어는 기준을 가리는 폴더의 마스크와 불투명도까지
 * 기준에서 물려받는다.
 *
 * 합성 폴더 안에 든 것은 폴더 밖의 것을 기준으로 삼지 않으므로, 묶음도 폴더마다 따로 센다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { isClipFolder } from "./clip-folder-groups";

/** 이어지고 있는 클리핑 묶음. */
interface ClipRun {
  /** 기준 레이어의 순번. */
  readonly base: number;
  /** 기준 위에 쌓은 클리핑된 것의 수. */
  readonly size: number;
}

export interface ClipRunState {
  /** 기준에 이을 수 있는 레이어인지. 합성 폴더면 들어갈 때 이었는지다. */
  readonly isJoined: (layer: ClipLayer) => boolean;
  /** 기준 바로 위에 놓을 레이어인지. */
  readonly isNextToBase: (layer: ClipLayer) => boolean;
  /** 기준에 이은 것을 하나 쌓았다. */
  readonly join: () => void;
  /** 클리핑하지 않은 것을 놓았다. `isOne`이면 요소나 합성 폴더 하나라, 이 레이어에 클리핑된 것을 이을 수 있다. */
  readonly start: (layer: ClipLayer, isOne: boolean) => void;
  /** 어느 레이어의 기준도 되지 못하는 것을 놓았다. */
  readonly interrupt: () => void;
  /** 합성 폴더의 내용을 놓기 시작한다. */
  readonly enter: (folder: ClipLayer) => void;
  /** 합성 폴더의 내용을 다 놓았다. 놓은 것이 없으면 "empty", 모두 숨은 것이면 "hidden"이다. */
  readonly leave: (folder: ClipLayer, content: "empty" | "hidden" | "shown") => void;
}

export function createClipRunState(): ClipRunState {
  let run: ClipRun | null = null;
  /** 합성 폴더에 들어갈 때 이어지고 있던 묶음. 안쪽 폴더의 것이 뒤에 온다. */
  const outer: (ClipRun | null)[] = [];
  const joined = new Set<number>();

  const continues = ({ clipBase }: ClipLayer): boolean => run !== null && clipBase === run.base;
  const join = (): void => {
    if (run !== null) run = { ...run, size: run.size + 1 };
  };
  return {
    isJoined: (layer) => (isClipFolder(layer) ? joined.has(layer.index) : continues(layer)),
    isNextToBase: (layer) => continues(layer) && run?.size === 0,
    join,
    start: ({ index }, isOne) => { run = isOne ? { base: index, size: 0 } : null; },
    interrupt: () => { run = null; },
    enter: (folder) => {
      if (continues(folder)) joined.add(folder.index);
      outer.push(run);
      run = null;
    },
    leave: ({ index }, content) => {
      run = outer.pop() ?? null;
      if (content === "empty") return;
      if (joined.has(index)) join();
      // 안에 든 것이 모두 숨은 폴더는 화면에 없다. 거기에 이으면 잘리지 않고 그대로 보인다.
      else run = content === "shown" ? { base: index, size: 0 } : null;
    },
  };
}
