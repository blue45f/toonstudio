import { useLayoutEffect, useState } from "react";
import type { StudioFloatingSurfaceViewport } from "./floating-surface";

type Insets = Pick<StudioFloatingSurfaceViewport, "insetTop" | "insetRight" | "insetBottom" | "insetLeft">;
const STATUS_RAIL = '#studio-app-shell [data-studio-global-status-rail]';

/** A visible desktop error owns its measured band, without overwriting saved window geometry. */
export function studioFloatingSurfaceStatusTop(rail: HTMLElement | null, base: number, width: number): number {
  if (!rail || width < 1024) return base;
  let top = base;
  for (const alert of rail.querySelectorAll<HTMLElement>('[role="alert"]')) {
    if (alert.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
    const rect = alert.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.bottom > 0) top = Math.max(top, Math.ceil(rect.bottom) + 8);
  }
  return top;
}

function readViewport(insets: Insets, rail: HTMLElement | null): StudioFloatingSurfaceViewport {
  const visualViewport = typeof window !== "undefined" ? window.visualViewport : null;
  const offsetLeft = visualViewport?.offsetLeft ?? 0;
  const offsetTop = visualViewport?.offsetTop ?? 0;
  const width = visualViewport?.width ?? globalThis.innerWidth ?? 1;
  return {
    width: offsetLeft + width,
    height: offsetTop + (visualViewport?.height ?? globalThis.innerHeight ?? 1),
    insetTop: studioFloatingSurfaceStatusTop(rail, offsetTop + (insets.insetTop ?? 0), width),
    insetRight: insets.insetRight ?? 0,
    insetBottom: insets.insetBottom ?? 0,
    insetLeft: offsetLeft + (insets.insetLeft ?? 0),
  };
}

export function useStudioFloatingSurfaceViewport(insets: Insets): StudioFloatingSurfaceViewport {
  const [viewport, setViewport] = useState(() => readViewport(insets, null));
  useLayoutEffect(() => {
    const rail = document.querySelector<HTMLElement>(STATUS_RAIL);
    let frame = 0;
    let observed = new Set<HTMLElement>();
    const sync = () => {
      frame = 0;
      const next = readViewport(insets, rail);
      setViewport((previous) => (Object.keys(next) as (keyof StudioFloatingSurfaceViewport)[]).every((key) => previous[key] === next[key]) ? previous : next);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync); };
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    const syncAlerts = () => {
      const next = new Set(rail?.querySelectorAll<HTMLElement>('[role="alert"]') ?? []);
      for (const old of observed) if (!next.has(old)) resize?.unobserve(old);
      for (const alert of next) if (!observed.has(alert)) resize?.observe(alert);
      observed = next;
      schedule();
    };
    if (rail) resize?.observe(rail);
    sync();
    syncAlerts();
    const mutations = rail && typeof MutationObserver === "function" ? new MutationObserver(syncAlerts) : null;
    if (rail) mutations?.observe(rail, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "inert"] });
    globalThis.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations?.disconnect();
      globalThis.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [insets]);
  return viewport;
}
