import { Monitor } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioColorSession } from "./studio-color-session";
import { pickStudioScreenColor, supportsStudioScreenColor } from "./studio-screen-color";

type ColorDraft = StudioColorSession | string;

interface ScreenColorProps {
  readonly session: ColorDraft;
  readonly onPick: (color: string) => void;
}

export function StudioScreenColorPicker({ session, onPick }: ScreenColorProps) {
  const bt = useBilingual("StudioScreenColorPicker");
  const request = useRef<AbortController | null>(null);
  const [feedback, setFeedback] = useState<{
    session: ColorDraft;
    state: "picking" | "failed";
  } | null>(null);
  const state = feedback?.session === session ? feedback.state : null;

  // 같은 대상에서 새로 입력한 값도 이전 스포이트 요청보다 우선한다.
  useLayoutEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, [session]);

  if (!supportsStudioScreenColor()) return null;

  async function pick() {
    if (request.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setFeedback({ session, state: "picking" });

    const cancel = () => {
      request.current = null;
      controller.abort();
      setFeedback(null);
    };
    window.addEventListener("pagehide", cancel, { signal });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") cancel();
    }, { signal });
    window.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }, { capture: true, signal });

    const result = await pickStudioScreenColor(signal);
    if (request.current !== controller) return;
    request.current = null;
    controller.abort();
    setFeedback(result.status === "failed" ? { session, state: "failed" } : null);
    if (result.status === "picked") onPick(result.color);
  }

  const picking = state === "picking";
  return (
    <div className="min-w-0 [word-break:keep-all]">
      <button type="button" data-studio-screen-color="true" onClick={pick}
        aria-disabled={picking || undefined} aria-busy={picking || undefined}
        className="flex min-h-11 w-full min-w-0 items-center justify-center gap-2 rounded-lg px-2 py-1 text-xs font-medium text-fg hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent">
        <ActionIcon icon={Monitor} glyph="screen" size={18} className="shrink-0" />
        <span aria-live="polite">{picking
          ? bt("색을 고르세요 · Esc로 취소", "Pick a color · Esc to cancel")
          : bt("화면에서 색 가져오기", "Pick a color from the screen")}</span>
      </button>
      {state === "failed" ? <p role="alert" className="text-xs text-warn">
        {bt("화면에서 색을 가져오지 못했어요. 다시 시도해 주세요.", "Couldn't pick a screen color. Please try again.")}
      </p> : null}
    </div>
  );
}
