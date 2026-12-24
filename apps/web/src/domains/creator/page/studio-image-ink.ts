/**
 * 페이지만 한 그림에서 색이 있는 칸을 잰다. 채우기와 번짐은 한 컷에만 칠해도 이렇게 저장되어, 그림의 칸만 보면 어느 컷의 색인지 알 수 없다.
 */
import { useEffect, useRef, useState } from "react";

import { measureCutSheetInk } from "../lettering/cut-sheet-ink";

import type { ImageEl } from "../studio-element-model";
import type { StudioImageInk } from "./studio-page-layout";

/** 그림마다 색이 있는 칸. 재지 못한 그림은 null이고, 아직 재는 중이면 없다. */
export function useStudioImageInk(images: readonly Pick<ImageEl, "src">[]): ReadonlyMap<string, StudioImageInk | null> {
  const [inks, setInks] = useState<ReadonlyMap<string, StudioImageInk | null>>(new Map());
  const asked = useRef(new Set<string>());
  const last = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    for (const { src } of images) {
      if (asked.current.has(src)) continue;
      asked.current.add(src);
      // 큰 그림 여러 장을 한꺼번에 풀면 메모리가 모자라므로 한 장씩 잰다.
      last.current = last.current.then(async () => {
        const ink = await measureCutSheetInk(src);
        setInks((current) => new Map(current).set(src, ink));
      });
    }
  }, [images]);
  return inks;
}
