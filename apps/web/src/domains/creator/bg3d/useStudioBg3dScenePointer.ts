import type { ThreeEvent } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";

type Pointer = (event: ThreeEvent<PointerEvent>) => void;

interface ScenePointer {
  readonly onClick: (event: ThreeEvent<MouseEvent>) => void;
  readonly onPointerMove?: Pointer | undefined;
  readonly onPointerDown?: Pointer;
  readonly onPointerUp?: Pointer;
}

/** R3F의 이벤트 등록은 유지하고, 실제 입력은 화면에 반영된 도구로만 보낸다. */
export function useStudioBg3dScenePointer(input: ScenePointer | null) {
  const committed = useRef<ScenePointer | null>(null);
  useLayoutEffect(() => {
    committed.current = input;
    return () => { committed.current = null; };
  }, [input]);
  const handlers = useMemo(() => ({
    onClick: (event: ThreeEvent<MouseEvent>) => committed.current?.onClick(event),
    onPointerMove: (event: ThreeEvent<PointerEvent>) => committed.current?.onPointerMove?.(event),
    onPointerDown: (event: ThreeEvent<PointerEvent>) => committed.current?.onPointerDown?.(event),
    onPointerUp: (event: ThreeEvent<PointerEvent>) => committed.current?.onPointerUp?.(event),
  }), []);
  // 숨긴 물체는 광선 검사에서 빼고, 이동·칠하기 도구를 끄면 해당 이벤트의 교차 검사도 멈춘다.
  return input ? {
    onClick: handlers.onClick,
    ...(input.onPointerMove && { onPointerMove: handlers.onPointerMove }),
    ...(input.onPointerDown && { onPointerDown: handlers.onPointerDown }),
    ...(input.onPointerUp && { onPointerUp: handlers.onPointerUp }),
  } : {};
}
