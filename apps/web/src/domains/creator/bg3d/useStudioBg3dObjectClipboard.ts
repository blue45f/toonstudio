"use no memo";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD, type StudioBg3dObjectClipboardActions,
  type StudioBg3dObjectClipboardHost, type StudioBg3dObjectClipboardState } from "./studio-bg3d-object-clipboard-ports";

const PREFIX = "TOONSTUDIO_BG3D_OBJECTS_V1\n";
const emptySubscribe = () => {};
function editable(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("input,textarea,select,[contenteditable]:not([contenteditable='false']),[data-studio-shortcut-boundary='true']"));
}
export function useStudioBg3dObjectClipboard(host: StudioBg3dObjectClipboardHost) {
  const live = useRef(host); live.current = host;
  const actions = useRef<StudioBg3dObjectClipboardActions | null>(null);
  const [loaded, setLoaded] = useState<{ session: object; actions: StudioBg3dObjectClipboardActions | null } | null>(null);
  const [state, setState] = useState<StudioBg3dObjectClipboardState>(EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD);
  const currentState = useRef(state); currentState.current = state;
  const session = host.session.current;
  const subscribeViewport = useCallback((listener: () => void) => host.viewport.subscribe?.(listener) ?? emptySubscribe, [host.viewport]);
  const viewport = useSyncExternalStore(subscribeViewport, () => host.viewport.current, () => null);
  useEffect(() => {
    if (!host.open || !session) return;
    let active = true, owned: StudioBg3dObjectClipboardActions | null = null;
    void import("./studio-bg3d-object-clipboard-controller").then(({ createStudioBg3dObjectClipboardController }) => {
      if (!active) return;
      owned = createStudioBg3dObjectClipboardController(() => live.current, (next) => { if (active) { currentState.current = next; setState(next); } });
      actions.current = owned; setLoaded({ session, actions: owned }); setState(EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD);
    }).catch(() => { if (active) {
      setLoaded({ session, actions: null }); setState({ ...EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD, error: "배경 클립보드 도구를 불러오지 못했어요. 편집기를 다시 열어 주세요." });
    } });
    return () => { active = false; owned?.dispose(); if (actions.current === owned) actions.current = null; };
  }, [host.open, session]);

  useEffect(() => {
    if (!host.open) return;
    const addedTabIndex = viewport !== null && !viewport.hasAttribute("tabindex");
    if (addedTabIndex) viewport.tabIndex = 0;
    const focus = (event: PointerEvent) => {
      if (!editable(event.target) && event.button === 0) live.current.viewport.current?.focus({ preventScroll: true });
    };
    const owns = (event: Event) => {
      const current = live.current, view = current.viewport.current, scope = current.scope.current;
      if (!current.open || !view || !scope || editable(event.target) || editable(document.activeElement)) return false;
      const target = event.target instanceof Node ? event.target : null;
      return Boolean((target && view.contains(target)) || (view.contains(document.activeElement) && (!target || target === document.body || scope.contains(target))));
    };
    const write = (event: ClipboardEvent, cut: boolean) => {
      if (!event.defaultPrevented && owns(event) && live.current.selectedIds.size > 0) actions.current?.writeEvent(event, cut);
    };
    const copy = (event: ClipboardEvent) => write(event, false), cut = (event: ClipboardEvent) => write(event, true);
    const paste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !owns(event) || !actions.current) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text.startsWith(PREFIX)) return;
      event.preventDefault(); event.stopImmediatePropagation(); void actions.current.paste(text);
    };
    const keydown = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && !event.isComposing && event.key === "Escape" && owns(event)
        && (currentState.current.busy || currentState.current.preview)) {
        event.preventDefault(); event.stopImmediatePropagation(); actions.current?.cancel(); return;
      }
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey)
        || !owns(event) || !actions.current) return;
      const key = event.key.toLowerCase();
      if (!["c", "v", "x", "d"].includes(key)) return;
      // copy/cut/paste의 브라우저 기본 이벤트는 유지하고 바깥 원고 편집기의 단축키만 격리한다.
      event.stopImmediatePropagation();
      if (key === "d") { event.preventDefault(); if (!event.repeat) void actions.current.duplicate(); }
    };
    viewport?.addEventListener("pointerdown", focus);
    window.addEventListener("keydown", keydown, true); window.addEventListener("copy", copy, true);
    window.addEventListener("cut", cut, true); window.addEventListener("paste", paste, true);
    return () => {
      viewport?.removeEventListener("pointerdown", focus);
      if (addedTabIndex && viewport?.getAttribute("tabindex") === "0") viewport.removeAttribute("tabindex");
      window.removeEventListener("keydown", keydown, true); window.removeEventListener("copy", copy, true);
      window.removeEventListener("cut", cut, true); window.removeEventListener("paste", paste, true);
    };
  }, [host.open, host.scope, viewport]);

  const ready = Boolean(loaded?.session === session && loaded?.actions && actions.current === loaded.actions);
  const current = loaded?.session === session ? state : EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD;
  return { ...current, ready, disabled: !ready || !host.isAvailable() || current.busy || current.preview !== null,
    isBusy: () => currentState.current.busy || currentState.current.preview !== null,
    selectedCount: host.selectedIds.size,
    captureSelection: () => actions.current?.captureSelection() ?? null,
    placeSelection: (input: import("./studio-bg3d-object-clipboard-ports").StudioBg3dPropPlacement) =>
      actions.current?.placeSelection(input) ?? Promise.resolve(false),
    copy: () => { void actions.current?.copy(); }, cut: () => { void actions.current?.copy(true); },
    paste: () => { void actions.current?.paste(); }, duplicate: () => { void actions.current?.duplicate(); }, cancel: () => actions.current?.cancel() };
}
export type StudioBg3dObjectClipboard = ReturnType<typeof useStudioBg3dObjectClipboard>;
