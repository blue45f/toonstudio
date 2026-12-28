"use no memo";
// 같은 도우미 호스트에서도 촬영과 객체 선택이 바뀐다.
import { useLayoutEffect, useRef, type RefObject } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StageOutputHost = Pick<StudioBg3dSceneAssistantHost, "outputScope" | "captureInFlightRef" | "isBatchRenderingShots">;

/** 정밀 편집에서 기록한 출력 범위는 현재 선택과 무관하며 한 장 저장과 ZIP에 함께 적용된다. */
export function StageOutputScopeNotice({ h, id, disabled, trigger }: {
  readonly h: StageOutputHost;
  readonly id: string;
  readonly disabled: boolean;
  readonly trigger: RefObject<HTMLButtonElement | null>;
}) {
  const bt = useBilingual("bg3d-output-object-scope");
  const ports = h.outputScope;
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (!restoreFocus.current || (ports?.settings && !ports.error)) return;
    restoreFocus.current = false;
    if (!ports?.settings && document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
  }, [ports?.settings, ports?.error, trigger]);
  if (!ports?.settings) return null;
  const count = ports.settings.nodeIds.length;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5 rounded-lg border border-line bg-panel p-2 text-xs leading-relaxed text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
      <p id={id} aria-live="polite">
        <strong className="block font-semibold">{ports.settings.mode === "selected"
          ? bt(`정밀 편집에서 지정한 객체 ${count}개와 하위 객체만 저장해요.`, `Only the objects marked in the advanced editor (${count}) and their children will be exported.`)
          : bt(`정밀 편집에서 지정한 객체 ${count}개와 하위 객체를 빼고 저장해요.`, `Objects marked in the advanced editor (${count}) and their children will be excluded.`)}</strong>
        {ports.missingCount > 0
          ? bt("지정한 객체 일부가 장면에 없어요. 출력 범위를 다시 확인해 주세요.", "Some objects are missing. Check the export scope.")
          : bt("화면에 보이는 인물이나 소품이 빠질 수 있어요.", "Some visible characters or props may be missing from the file.")}
      </p>
      <button type="button" aria-describedby={id} disabled={disabled || ports.disabled || h.isBatchRenderingShots}
        className={cn("min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 py-1 font-semibold hover:bg-raised disabled:cursor-not-allowed disabled:text-fg-2", STUDIO_FOCUS_RING)}
        onClick={event => {
          if (disabled || !h.outputScope?.settings || h.outputScope.disabled || h.isBatchRenderingShots || h.captureInFlightRef?.current) return;
          restoreFocus.current = document.activeElement === event.currentTarget;
          ports.change("all");
        }}>
        {bt("전체 객체로 변경", "Switch to all objects")}
      </button>
      {ports.error && <p role="alert">{bt(ports.error, "Could not change the export scope. Check the scene and try again.")}</p>}
    </div>
  );
}
