import { useLayoutEffect, useMemo, useState } from "react";
import { CANVAS_W } from "../studio-assets";
import { resolveStudioVisibleDocumentPlacement } from "../studio-view-controls";
import { commitExpandedLiveWorkspace, readExpandedLiveWorkspace } from "../studio-cuttoon-editor/studio-expanded-tool-live-adapters";
import type { StudioSceneDocumentTransform } from "../studio-scene-provider";
import type { StudioCanvasViewportProps } from "../canvas/StudioCanvasViewportTypes";
import { StudioWebtoonViewAreaOverlay, type WebtoonViewAreaAspectRatio } from "./StudioWebtoonViewAreaOverlay";

type ViewProps = Pick<StudioCanvasViewportProps, "activePage" | "canvasH" | "localHiddenElementIds" | "wrapRef" | "scrollViewportStore">;

export default function StudioDocumentViewAreaGuide({ viewport, host, transform, projectId, onClose }: {
  viewport: ViewProps;
  host: HTMLElement;
  transform: StudioSceneDocumentTransform;
  projectId: string;
  onClose: () => void;
}) {
  const { activePage, canvasH, localHiddenElementIds, wrapRef, scrollViewportStore } = viewport;
  const [settings, setSettings] = useState(() => readExpandedLiveWorkspace(projectId).webtoonViewArea);
  const [scrollTop, setScrollTop] = useState(0);
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const placement = resolveStudioVisibleDocumentPlacement({
        documentWidth: CANVAS_W, documentHeight: canvasH,
        canvasFlipH: transform.scaleX * transform.scaleY < 0, canvasRotation: transform.rotation,
        hostRect: host.getBoundingClientRect(), viewportRect: wrap.getBoundingClientRect(),
      });
      if (placement) setScrollTop(placement.bounds.y);
    };
    measure();
    const unsubscribe = scrollViewportStore.subscribe(measure);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(wrap);
    observer?.observe(host);
    return () => { observer?.disconnect(); unsubscribe(); };
  }, [canvasH, host, scrollViewportStore, transform, wrapRef]);

  const panels = useMemo(() => activePage.elements.flatMap((element) =>
    element.type === "frame" && !element.hidden && !localHiddenElementIds.has(element.id)
      ? [{ id: element.id, y: element.y, height: element.height }]
      : [],
  ), [activePage.elements, localHiddenElementIds]);

  const updateSettings = (patch: Partial<Pick<typeof settings, "maskOpacity" | "visible" | "aspectRatio">>, message: string) => {
    commitExpandedLiveWorkspace(projectId, "webtoon-view-area-overlay", message,
      (previous) => ({ ...previous, webtoonViewArea: { ...previous.webtoonViewArea, ...patch } }));
    setSettings((current) => ({ ...current, ...patch }));
  };
  const cssTransform = `translate(${transform.offsetX}px, ${transform.offsetY}px) rotate(${transform.rotation}deg) scale(${transform.scaleX}, ${transform.scaleY})`;
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 max-h-[40%] overflow-y-auto">
      <StudioWebtoonViewAreaOverlay
        canvasWidth={CANVAS_W} canvasHeight={canvasH} scrollTop={scrollTop} panels={panels}
        maskHost={host} maskTransform={cssTransform} visible aspectRatio={settings.aspectRatio} maskOpacity={settings.maskOpacity}
        onToggleVisible={() => { updateSettings({ visible: false }, "원고 시야 가이드를 닫았습니다."); onClose(); }}
        onChangeAspectRatio={(aspectRatio: WebtoonViewAreaAspectRatio) => updateSettings({ aspectRatio }, "원고 시야 가이드의 화면비를 변경했습니다.")}
        onChangeMaskOpacity={(maskOpacity) => updateSettings({ maskOpacity }, "원고 시야 가이드의 농도를 변경했습니다.")}
      />
    </div>
  );
}
