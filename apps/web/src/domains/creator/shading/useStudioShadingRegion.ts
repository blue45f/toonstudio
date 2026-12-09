import { useCallback, useContext, useLayoutEffect, useRef, useState } from "react";

import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import { DEFAULT_STUDIO_SHADING_REGION, type StudioShadingRegionSettings } from "./studio-shading-region-mask";

export interface StudioShadingRegionSnapshot {
  readonly key: string;
  readonly epoch: number;
  readonly settings: StudioShadingRegionSettings;
}

/** 패널의 임시 영역만 소유한다. 문서 변경과 권한 판정은 기존 shading commit에 남긴다. */
export function useStudioShadingRegion(targetKey: string) {
  const lifecycle = useContext(StudioDocumentRuntimeContext);
  const key = JSON.stringify([lifecycle?.documentKey, lifecycle?.instanceId, targetKey]);
  const [stored, setEntry] = useState({ key, settings: DEFAULT_STUDIO_SHADING_REGION, drawing: false });
  const entry = stored.key === key ? stored : { key, settings: DEFAULT_STUDIO_SHADING_REGION, drawing: false };
  // 같은 대상 키로 돌아와도 이전 문서·원본의 임시 영역을 되살리지 않는다.
  if (entry !== stored) setEntry(entry);
  const { settings, drawing } = entry;
  const current = useRef({ key, settings, drawing, epoch: 0, mounted: true });
  useLayoutEffect(() => {
    const previous = current.current;
    current.current = { key, settings, drawing, epoch: previous.epoch + (previous.key === key ? 0 : 1), mounted: true };
  }, [key, settings, drawing]);
  useLayoutEffect(() => () => {
    current.current = { ...current.current, epoch: current.current.epoch + 1, mounted: false };
  }, []);

  const onChange = useCallback((next: StudioShadingRegionSettings) => {
    current.current = { key, settings: next, drawing: false, epoch: current.current.epoch + 1, mounted: true };
    setEntry({ key, settings: next, drawing: false });
  }, [key]);
  const onDrawingChange = useCallback((next: boolean) => {
    const value = current.current.key === key ? current.current.settings : DEFAULT_STUDIO_SHADING_REGION;
    current.current = { key, settings: value, drawing: next, epoch: current.current.epoch + 1, mounted: true };
    setEntry({ key, settings: value, drawing: next });
  }, [key]);
  const capture = useCallback((): StudioShadingRegionSnapshot => {
    const value = current.current;
    return { key: value.key, settings: value.settings, epoch: value.epoch };
  }, []);
  const isCurrent = useCallback((snapshot: StudioShadingRegionSnapshot) => {
    const value = current.current;
    return value.mounted && !value.drawing && value.key === snapshot.key
      && value.epoch === snapshot.epoch && value.settings === snapshot.settings;
  }, []);
  return { key, settings, drawing, onChange, onDrawingChange, capture, isCurrent };
}
