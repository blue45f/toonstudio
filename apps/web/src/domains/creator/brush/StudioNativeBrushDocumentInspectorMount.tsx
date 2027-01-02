import { Suspense } from "react";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import "../studio-brush-canvas-status-i18n";

import type { StudioNativeBrushDocumentInspectorProps } from "./StudioNativeBrushDocumentInspector";

const Inspector = lazyRetry(
  () => import("./StudioNativeBrushDocumentInspector"),
  "StudioNativeBrushDocumentInspector",
);

/** The engine itself is created only after an explicit conversion request, never on mount. */
export function StudioNativeBrushDocumentInspectorMount(props: StudioNativeBrushDocumentInspectorProps) {
  const t = useT();
  if (!props.onPrepare) return null;
  return <Suspense fallback={<p className="text-xs text-fg-3">{t("studio.brushCanvasStatus.brush.nativeOpening", "네이티브 브러시 변환 도구를 여는 중…")}</p>}>
    <Inspector {...props} />
  </Suspense>;
}
