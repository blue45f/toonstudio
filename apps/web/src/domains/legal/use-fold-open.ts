import { useState } from "react";
import type { SyntheticEvent } from "react";

/** 검색칸이 든 접기. 처음엔 거르는 중일 때만 열고, 뒤로는 누른 대로 둬서 검색어를 지워도 닫히지 않는다. */
export function useFoldOpen(initial: boolean) {
  const [open, setOpen] = useState(initial);
  return {
    open,
    onToggle: (event: SyntheticEvent<HTMLDetailsElement>) => setOpen(event.currentTarget.open),
  };
}
