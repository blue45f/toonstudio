import { actorMarkerColor } from "./character-cast-presentation";

import { cn } from "@/shared/lib/utils";

/** 색이 바뀌거나 서로의 자리를 바꿔도 배역 번호가 따라다닌다. */
export function CharacterCastLabel({ number, children }: { number: number; children: string }) {
  return <span className="inline-flex items-center gap-1.5">
    <span className={cn("grid size-4 shrink-0 place-items-center rounded-full bg-current", actorMarkerColor(number))}>
      <span className={number === 1 ? "text-on-accent" : "text-panel"}>{number}</span>
    </span>
    {children}
  </span>;
}
