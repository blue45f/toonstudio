/**
 * 투명색으로 칠하기. 켜져 있으면 펜이 색을 칠하는 대신 지금 브러시의 모양 그대로 지운다.
 *
 * 색을 고르거나 도구 단추를 누르면(펜을 다시 눌러도) 꺼지고, 브러시·크기·불투명도는 바꿔도 켜진 채로 남는다.
 * 탭마다 하나이며 저장하지 않으므로 새로 열면 늘 꺼져 있다. 펜 내리기 경로가 React 밖에서 바로 읽는다.
 */
import { useCallback, useEffect, useState, useSyncExternalStore, type SetStateAction } from "react";

import { setStudioPenErases, useStudioPenErases } from "./studio-pen-erase-store";

import type { DrawMode } from "../workspace/editor-tool-model";

let active = false;
const listeners = new Set<() => void>();

export function isStudioTransparentColorActive(): boolean {
  return active;
}

export function setStudioTransparentColorActive(next: boolean): void {
  if (active === next) return;
  active = next;
  for (const listener of listeners) listener();
}

export function subscribeStudioTransparentColor(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 단축키·다이얼이 눌렸을 때 켜야 하는지. 도구를 펜으로 바꾸면 색이 다시 골라지므로 바꾸기 전에 묻는다. */
export function planStudioTransparentColorToggle(current: { readonly tool: string; readonly drawMode: string }): boolean {
  return !(active && current.tool === "draw" && current.drawMode === "pen");
}

export function useStudioTransparentColorActive(): boolean {
  return useSyncExternalStore(subscribeStudioTransparentColor, isStudioTransparentColorActive, () => false);
}

/** 칠할 색. 팔레트·스포이트·최근 색·저장한 브러시 어디서 정하든 색을 정하면 투명색은 꺼진다. */
export function useStudioPaintColorState(initial: string) {
  const [color, setColorState] = useState(initial);
  const setColor = useCallback((next: SetStateAction<string>) => {
    setStudioTransparentColorActive(false);
    setColorState(next);
  }, []);
  return [color, setColor] as const;
}

/** 펜이 아닌 도구로 옮기면 끈다. 나중에 펜으로 돌아왔을 때 모르는 사이에 지우지 않게 한다. */
export function useStudioTransparentColorToolSync(tool: string, drawMode: DrawMode): void {
  useEffect(() => {
    if (tool === "draw" && drawMode === "pen") return;
    setStudioTransparentColorActive(false);
    setStudioPenErases(false);
  }, [tool, drawMode]);
}

/** 화면 표면을 고를 때 쓸 그리기 방식. 투명색으로 칠하거나 펜의 뒤쪽으로 지우는 동안에는 지우개처럼 본문에서 바로 지워져야 한다. */
export function useStudioSurfaceDrawMode(tool: string, drawMode: DrawMode): DrawMode {
  const transparent = useStudioTransparentColorActive();
  const penErases = useStudioPenErases();
  return (transparent || penErases) && tool === "draw" && drawMode === "pen" ? "eraser" : drawMode;
}
