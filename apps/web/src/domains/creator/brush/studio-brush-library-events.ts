import { useEffect, useRef } from "react";

export const STUDIO_BRUSH_LIBRARY_CHANGED_EVENT =
  "toonstudio-studio-v12-brush-library-changed";

export function useStudioBrushLibraryChangedEvent(onChange: () => void): void {
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  useEffect(() => {
    const handleLibraryChange = () => {
      onChangeRef.current();
    };
    globalThis.addEventListener?.(STUDIO_BRUSH_LIBRARY_CHANGED_EVENT, handleLibraryChange);
    return () => {
      globalThis.removeEventListener?.(STUDIO_BRUSH_LIBRARY_CHANGED_EVENT, handleLibraryChange);
    };
  }, []);
}
