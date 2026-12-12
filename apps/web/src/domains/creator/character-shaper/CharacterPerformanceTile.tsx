import type { CSSProperties } from "react";

export function CharacterPerformanceTile({ id, label, style }: {
  readonly id: string;
  readonly label: string;
  readonly style: CSSProperties;
}) {
  return (
    <span className="grid size-full place-items-center overflow-hidden bg-canvas">
      <span
        role="img"
        aria-label={label}
        data-character-performance-render={id}
        className="block aspect-[4/5] h-full max-w-full bg-no-repeat"
        style={style}
      />
    </span>
  );
}
