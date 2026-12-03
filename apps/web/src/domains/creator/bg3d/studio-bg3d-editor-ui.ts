export const STUDIO_BG3D_CONTROL_BUTTON =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

export const STUDIO_BG3D_ICON_BUTTON =
  "inline-grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg-3 transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function studioBg3dClassNames(
  ...classes: Array<string | false | null | undefined>
): string {
  return classes.filter(Boolean).join(" ");
}

export const STUDIO_BG3D_TRANSPARENT_CHECKERBOARD_STYLE = Object.freeze({
  backgroundImage:
    "repeating-conic-gradient(var(--color-panel) 0% 25%, var(--color-raised) 0% 50%)",
  backgroundSize: "16px 16px",
});

export function roundStudioBg3dNumber(value: number, precision: number): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}
