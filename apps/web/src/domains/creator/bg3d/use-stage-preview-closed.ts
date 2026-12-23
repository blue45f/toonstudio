import { useEffect, useRef, useState } from "react";

/** 장면 미리보기를 닫았는지. 누른 단추가 사라지므로, 되돌리는 단추가 나타날 때 초점을 넘긴다. */
export function useStagePreviewClosed() {
  const [previewClosed, setPreviewClosed] = useState(false);
  const toggled = useRef(false);

  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    document.querySelector<HTMLElement>(previewClosed ? "[data-stage-preview-open]" : "[data-stage-preview-close]")
      ?.focus({ preventScroll: true });
  }, [previewClosed]);

  const togglePreview = (closed: boolean) => {
    toggled.current = true;
    setPreviewClosed(closed);
  };
  return { previewClosed, setPreviewClosed, togglePreview };
}
