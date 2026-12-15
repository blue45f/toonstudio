import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { StudioAsset } from "../assets/asset-library";
import { createStudioEyedropperPreviewStore } from "../color/eyedropper-preview-store";
import type { StudioReferenceBoardDocument, StudioReferenceBoardItem, StudioReferenceBoardItemView } from "../studio-reference-board";
import { createStudioReferenceLoupeFrame, studioReferenceColorSampleGeometry, type StudioReferenceColorRasterCache } from "./studio-reference-loupe";
import type { ReferencePanelSettings } from "../workspace/reference-panel";

interface ReferenceLoupeOptions {
  readonly enabled: boolean;
  readonly selectedId: string | null;
  readonly asset: StudioAsset | null;
  readonly cache: StudioReferenceColorRasterCache | null;
  readonly scope: StudioReferenceBoardDocument;
  readonly layout: ReferencePanelSettings;
}

type ReferencePointerEvent = PointerEvent<HTMLButtonElement>;
type ReferenceColorCommit = (item: StudioReferenceBoardItem, view: StudioReferenceBoardItemView, event: ReferencePointerEvent) => void;

function active(options: ReferenceLoupeOptions, item: StudioReferenceBoardItem) {
  const { asset, cache } = options;
  return options.enabled && item.id === options.selectedId && cache?.itemId === item.id
    && asset && cache.source === asset.dataUrl ? { asset, cache } : null;
}

/** 포인터 미리보기는 패널/원고 상태 대신 기존 rAF 저장소의 구독자만 갱신한다. */
export function useStudioReferenceLoupe(options: ReferenceLoupeOptions) {
  const [store] = useState(createStudioEyedropperPreviewStore);
  const current = useRef(options);
  current.current = options;
  const { enabled, selectedId, asset, cache, scope, layout } = options;
  useEffect(() => {
    store.hide();
    // StrictMode 재설정에서도 같은 저장소를 재사용하며 예약 프레임만 해제한다.
    return () => store.hide();
  }, [store, enabled, selectedId, asset, cache, scope, layout]);

  const preview = (item: StudioReferenceBoardItem, view: StudioReferenceBoardItemView, event: ReferencePointerEvent) => {
    const source = active(current.current, item);
    const board = event.currentTarget.closest<HTMLElement>("[data-reference-board-canvas]");
    if (!source || !board) { store.hide(); return; }
    const rect = board.getBoundingClientRect();
    const frame = createStudioReferenceLoupeFrame(source.cache.raster,
      { x: event.clientX - rect.left, y: event.clientY - rect.top },
      studioReferenceColorSampleGeometry(item, view, rect, source.asset, source.cache.raster),
      { clientX: event.clientX, clientY: event.clientY, pointerType: event.pointerType });
    if (frame) store.publish(frame); else store.hide();
  };

  const finish = (item: StudioReferenceBoardItem, view: StudioReferenceBoardItemView, event: ReferencePointerEvent, commit: ReferenceColorCommit) => {
    if (event.pointerType !== "touch") return;
    // 터치는 손가락을 움직여 확인한 마지막 픽셀을 기존 정본 색 선택으로 보낸다.
    if (active(current.current, item)) commit(item, view, event);
    store.hide();
  };

  return { store, preview, finish, hide: store.hide };
}
