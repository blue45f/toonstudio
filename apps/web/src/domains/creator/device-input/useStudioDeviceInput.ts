import { useEffect, useRef } from "react";

import type { StudioDeviceInputHost } from "./studio-device-input-editor";

/** 처음 화면을 그리는 데에는 필요 없어서 편집기가 열린 뒤에 불러온다. */
export function useStudioDeviceInput(host: StudioDeviceInputHost): void {
  const latest = useRef(host);
  useEffect(() => { latest.current = host; });
  useEffect(() => {
    let closed = false;
    let stop: (() => void) | null = null;
    import("./studio-device-input-editor").then(({ attachStudioDeviceInput }) => {
      if (!closed) stop = attachStudioDeviceInput(window, () => latest.current);
    }).catch((error: unknown) => { console.warn("보조 기기 입력을 불러오지 못했습니다.", error); });
    return () => { closed = true; stop?.(); };
  }, []);
}
