import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface OpacityStatus { readonly supported: boolean; readonly opacity: number }
interface OpacityBridge {
  get(): Promise<unknown>;
  set(opacity: number): Promise<unknown>;
  subscribe(listener: (value: unknown) => void): () => void;
}
function callable(value: unknown): value is (...args: unknown[]) => unknown { return typeof value === "function"; }
function readBridge(): OpacityBridge | null {
  const value: unknown = Reflect.get(globalThis, "toonstudioDesktop");
  if (!value || typeof value !== "object") return null;
  const get: unknown = Reflect.get(value, "getWindowOpacity"), set: unknown = Reflect.get(value, "setWindowOpacity");
  const subscribe: unknown = Reflect.get(value, "onWindowOpacityChanged");
  if (!callable(get) || !callable(set) || !callable(subscribe)) return null;
  return { get: async () => get(), set: async (opacity) => set(opacity), subscribe(listener) {
    const cleanup = subscribe(listener);
    return () => { if (callable(cleanup)) cleanup(); };
  } };
}
function parseStatus(value: unknown): OpacityStatus {
  if (!value || typeof value !== "object" || !("supported" in value) || !("opacity" in value)
    || typeof value.supported !== "boolean" || typeof value.opacity !== "number"
    || !Number.isFinite(value.opacity) || value.opacity < 0.2 || value.opacity > 1) {
    throw new Error("창 투명도 응답을 확인하지 못했어요.");
  }
  return { supported: value.supported, opacity: value.opacity };
}

/** 웹에서는 숨기고 실제 데스크톱 셸에서만 OS 창 투명도를 조절한다. */
export function StudioBg3dDesktopWindowOpacity() {
  const copy = useBilingual("bg3d-desktop-window-opacity");
  const [bridge] = useState(readBridge), [status, setStatus] = useState<OpacityStatus | null>(null);
  const [error, setError] = useState(false), [busy, setBusy] = useState(false), generation = useRef(0);
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    const update = (value: unknown) => {
      if (!active) return;
      try { setStatus(parseStatus(value)); setError(false); } catch { setError(true); }
    };
    const initialGeneration = generation.current;
    let unsubscribe = () => {};
    try { unsubscribe = bridge.subscribe((value) => {
      if (!active) return;
      generation.current += 1; setBusy(false); update(value);
    }); } catch { setError(true); }
    void bridge.get().then((value) => { if (generation.current === initialGeneration) update(value); },
      () => { if (active && generation.current === initialGeneration) setError(true); });
    return () => {
      active = false; generation.current += 1;
      try { unsubscribe(); } catch { console.warn("창 투명도 알림 연결을 해제하지 못했어요."); }
      // 창 복원은 네이티브 메뉴와 전역 단축키로도 가능하다.
      void bridge.set(1).catch(() => { console.warn("창 투명도를 복원하지 못했어요. 보기 메뉴에서 복원해 주세요."); });
    };
  }, [bridge]);
  if (!bridge || status?.supported === false) return null;
  const change = async (opacity: number) => {
    const current = ++generation.current;
    setBusy(true); setError(false);
    try { const value = parseStatus(await bridge.set(opacity)); if (current === generation.current) setStatus(value); }
    catch { if (current === generation.current) setError(true); }
    finally { if (current === generation.current) setBusy(false); }
  };
  return <details className="rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{copy("창 투명도", "Window opacity")}</summary>
    <label className="flex min-h-11 flex-wrap items-center gap-2 text-xs">
      <span>{copy("불투명도", "Opacity")} {Math.round((status?.opacity ?? 1) * 100)}%</span>
      <input aria-label={copy("창 불투명도", "Window opacity")} type="range" min="20" max="100" step="5"
        className="h-11 min-w-0 flex-1" value={Math.round((status?.opacity ?? 1) * 100)} disabled={!status || busy}
        onChange={(event) => { void change(Number(event.target.value) / 100); }} />
    </label>
    <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-xs disabled:opacity-50" disabled={busy}
      onClick={() => { void change(1); }}>{copy("100%로 복원", "Restore 100%")}</button>
    <p className="mt-2 text-xs leading-5 text-fg-2">{copy("복원 단축키: Ctrl/⌘ + Alt/⌥ + 0. 배경 편집을 닫으면 100%로 돌아와요.", "Restore: Ctrl/⌘ + Alt/⌥ + 0. Closing the background editor restores 100%.")}</p>
    {error ? <p role="alert" className="mt-2 text-xs leading-5 text-warn">{copy("창 투명도를 변경하지 못했어요. 보기 메뉴에서 복원하거나 다시 시도해 주세요.", "Could not change window opacity. Restore it from the View menu or try again.")}</p> : null}
  </details>;
}
