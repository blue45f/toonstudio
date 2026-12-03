/**
 * 엔진 하나를 만들고 무대 크기·움직임 줄이기·탭 숨김·창 초점을 이어 준다.
 * React에는 useSyncExternalStore로 이산 스냅숏만 넘긴다(걷는 동안 프레임마다 다시 그리지 않는다).
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";

import type { PlazaZoneId } from "../plaza-types";

import { PlazaFloorEngine } from "./PlazaFloorEngine";
import type { FloorEngineOptions, FloorSnapshot } from "./PlazaFloorEngine";

export interface FloorEngineHookOptions extends Partial<FloorEngineOptions> {
  readonly initialSize?: { readonly w: number; readonly h: number };
}

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function defaultRaf(cb: FrameRequestCallback): number {
  return window.requestAnimationFrame(cb);
}
function defaultCancel(id: number): void {
  window.cancelAnimationFrame(id);
}
function defaultNow(): number {
  return performance.now();
}

function createEngine(options: FloorEngineHookOptions | undefined, startZone: PlazaZoneId | null): PlazaFloorEngine {
  const engine = new PlazaFloorEngine({
    raf: options?.raf ?? defaultRaf,
    cancelRaf: options?.cancelRaf ?? defaultCancel,
    now: options?.now ?? defaultNow,
  });
  engine.setStartZone(startZone);
  return engine;
}

/** 지금 움직임 줄이기 설정인지(matchMedia가 없으면 false). */
export function readReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(REDUCED_QUERY).matches;
}

export function usePlazaFloorEngine(
  rootRef: RefObject<HTMLElement | null>,
  startZone: PlazaZoneId | null,
  options?: FloorEngineHookOptions,
): { readonly engine: PlazaFloorEngine; readonly snapshot: FloorSnapshot; readonly reducedMotion: boolean } {
  const [engine] = useState(() => createEngine(options, startZone));
  const [reducedMotion, setReducedMotion] = useState(readReducedMotion);
  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
  const initialW = options?.initialSize?.w;
  const initialH = options?.initialSize?.h;

  useEffect(() => {
    engine.setReducedMotion(reducedMotion);
  }, [engine, reducedMotion]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(REDUCED_QUERY);
    const onChange = () => setReducedMotion(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (initialW !== undefined && initialH !== undefined) engine.setSize(initialW, initialH);
    if (!root || typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver((entries) => {
      const box = entries[entries.length - 1]?.contentRect;
      if (box) engine.setSize(Math.round(box.width), Math.round(box.height));
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [engine, rootRef, initialW, initialH]);

  useEffect(() => {
    const onVisibility = () => engine.setHidden(document.visibilityState === "hidden");
    const onBlur = () => engine.clearKeys();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
    };
  }, [engine]);

  useEffect(() => () => engine.destroy(), [engine]);

  return { engine, snapshot, reducedMotion };
}
