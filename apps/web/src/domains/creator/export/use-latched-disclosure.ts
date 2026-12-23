import { useState } from "react";

/** 살펴볼 것이 생기면 펼치되, 문제가 풀렸다고 저절로 접지는 않는 접기 상태. 접는 일은 사용자가 한다. */
export function useLatchedDisclosure(needsOpen: boolean) {
  const [open, setOpen] = useState(needsOpen);
  const [lastNeedsOpen, setLastNeedsOpen] = useState(needsOpen);
  if (needsOpen !== lastNeedsOpen) {
    setLastNeedsOpen(needsOpen);
    if (needsOpen) setOpen(true);
  }
  return { open, onToggle: setOpen };
}
