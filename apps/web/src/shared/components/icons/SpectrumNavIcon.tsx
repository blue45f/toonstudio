import type { LucideIcon } from "lucide-react";
import type { ReactElement } from "react";
import { cx } from "@/shared/lib/cx";
import { resolveSpectrumNavDomain, type SpectrumNavDomain } from "./spectrum-nav-domain";
import { IconArtwork } from "./IconArtwork";
import "./spectrum-nav-icon.css";

export type { SpectrumNavDomain } from "./spectrum-nav-domain";
export type SpectrumNavScale = "sm" | "md" | "lg";

export type SpectrumGlyph = readonly [body: string, detail: string, outline: string, trim?: string];

const GLYPHS: Readonly<Record<string, SpectrumGlyph>> = {
  home: [
    "M3.5 10.5 12 3l8.5 7.5v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z",
    "M9.5 21v-6a2.5 2.5 0 0 1 5 0v6Z",
    "M2 11 10.7 3.6a2 2 0 0 1 2.6 0L22 11M4 10v8.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V10M9.5 21v-6a2.5 2.5 0 0 1 5 0v6",
    "M4 10 12 3l8 7Z",
  ],
  make: [
    "M3 21 6 10 13 7l4 4-3 7Z",
    "M12 6 16 2l6 6-4 4Zm-3 7a1.7 1.7 0 1 1 0 3.4A1.7 1.7 0 0 1 9 13Z",
    "M3 21 5.5 10 13 7m4 4-3 7.5L3 21l5-5M9.2 13a1.65 1.65 0 1 0 0 3.3 1.65 1.65 0 1 0 0-3.3ZM12 6l4-4 6 6-4 4Z",
    "m6 10 6-2-3 3Z",
  ],
  studio: [
    "M2.5 7A2.5 2.5 0 0 1 5 4.5h5l3 3h6a2.5 2.5 0 0 1 2.5 2.5v7.5A2.5 2.5 0 0 1 19 20H5a2.5 2.5 0 0 1-2.5-2.5Z",
    "M3 10V6l1.5-1H10l3 3h6l2 2Z",
    "M2.5 7A2.5 2.5 0 0 1 5 4.5h4.2c1.8 0 2.7 3 4.4 3H19a2.5 2.5 0 0 1 2.5 2.5v7.5A2.5 2.5 0 0 1 19 20H5a2.5 2.5 0 0 1-2.5-2.5ZM3 11h18",
    "M14 14h4v3h-4Z",
  ],
  explore: [
    "M2 10.5a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0Z",
    "m10.5 5.5 1.6 3.4 3.4 1.6-3.4 1.6-1.6 3.4-1.6-3.4-3.4-1.6 3.4-1.6Z",
    "M2.5 10.5a8 8 0 1 0 16 0 8 8 0 1 0-16 0ZM16.5 16.5 21.5 21.5",
  ],
  market: [
    "M4 8h16l1 10a2.5 2.5 0 0 1-2.5 3h-13A2.5 2.5 0 0 1 3 18Z",
    "M12 10.5 13.45 13.55 16.5 15 13.45 16.45 12 19.5l-1.45-3.05L7.5 15l3.05-1.45Z",
    "M4.2 7.5h15.6l1.1 10.8a2.4 2.4 0 0 1-2.4 2.7h-13a2.4 2.4 0 0 1-2.4-2.7ZM8 9V6.5a4 4 0 1 1 8 0V9",
  ],
  community: [
    "M2 10c0-4 4-7 9-7s9 3 9 7-4 7-9 7l-2-.2L4 19l.6-4.5A6 6 0 0 1 2 10Z",
    "M20 11q4 2 0 7l.5 3-4-1.8-6-2.2q8 1 9.5-6Z",
    "M2 10c0-4 4-7 9-7s9 3 9 7-4 7-9 7l-2-.2L4 19l.6-4.5A6 6 0 0 1 2 10Zm19.5 4q.5 2-1.4 4l.5 3-4-1.5h-2M7.8 10h.1m3.1 0h.1m3.1 0h.1",
    "M5 9h11v2H5Z",
  ],
  learn: [
    "M2.5 5.5q4.8-2.5 9.5.6 4.7-3.1 9.5-.6V19q-4.8-2.5-9.5.6-4.7-3.1-9.5-.6Z",
    "M15 5.2 18.5 4v8L17 10.8 15 12Z",
    "M2.5 5.5q4.8-2.5 9.5.6 4.7-3.1 9.5-.6V19q-4.8-2.5-9.5.6-4.7-3.1-9.5-.6ZM12 6.1v13.5M6 9.5l2.5.5M6 13l2.5.5",
    "M3 6q4-2 9 .5v12Q8 16 3 18Z",
  ],
  "virtual-studio": ["M3.5 6.5l5.5-2 6 2 5.5-2v12.8l-5.5 2-6-2-5.5 2Z", "M12 7.2a2.6 2.6 0 0 1 2.6 2.6c0 2-2.6 4.7-2.6 4.7s-2.6-2.7-2.6-4.7A2.6 2.6 0 0 1 12 7.2Z", "M3.5 6.5l5.5-2 6 2 5.5-2v12.8l-5.5 2-6-2-5.5 2Zm5.5-2v12.8m6-10.8v12.8"],
  production: [
    "M3 5h18v16H3Z",
    "M3 6h18v4H3Z",
    "M7.5 3v4m9-4v4M3 10h18M5.5 5h13A2.5 2.5 0 0 1 21 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5Zm3 10.5 2 2 5-4.5",
    "M4 10h16v9H4Z",
  ],
  publish: ["M4.2 8.2L12 4l7.8 4.2v7.6L12 20l-7.8-4.2Z", "M12 12l7.8-3.8L12 4 4.2 8.2Z", "M19.8 11.2V8.2L12 4 4.2 8.2v7.6L12 20l2.2-1.2M4.2 8.2L12 12l7.8-3.8M12 12v8m3.4-2.4l1.7 1.7 3.4-3.6"],
  "all-menu": [
    "M3 3h7v7H3Zm0 11h7v7H3Zm11 0h7v7h-7Z",
    "M17.5 2.1 19 5.3l3.3 1.3L19 8l-1.5 3.3L16 8l-3.2-1.4L16 5.3Z",
    "M4.5 3h4A1.5 1.5 0 0 1 10 4.5v4A1.5 1.5 0 0 1 8.5 10h-4A1.5 1.5 0 0 1 3 8.5v-4A1.5 1.5 0 0 1 4.5 3Zm0 11h4a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 8.5 21h-4A1.5 1.5 0 0 1 3 19.5v-4A1.5 1.5 0 0 1 4.5 14Zm11 0h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 14 19.5v-4A1.5 1.5 0 0 1 15.5 14ZM17.5 3v7M14 6.5h7",
    "M4 4h5v5H4Z",
  ],
  rest: ["M4.5 10h11.5v4.5a5 5 0 0 1-5 5H9.5a5 5 0 0 1-5-5Z", "M6 12h8.5v2.2a3.3 3.3 0 0 1-3.3 3.3H9.3A3.3 3.3 0 0 1 6 14.2Z", "M4.5 10h11.5v4.5a5 5 0 0 1-5 5H9.5a5 5 0 0 1-5-5Zm11.5 1h1.8a2.5 2.5 0 0 1 0 5H16M7.8 6.8V4.8m4.2 2V4.8"],
  personal: ["M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2h6.2a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2Z", "M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2H3.8Z", "M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2h6.2a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2Zm0 2.5h16.4"],
  library: ["M4.5 4.5h3.5v15H4.5Zm5 0h3.5v15H9.5Z", "M14.5 5.2l3.4-.7 2.3 14.4-3.4.7Z", "M4.5 4.5h3.5v15H4.5Zm5 0h3.5v15H9.5Zm5 .7 3.4-.7 2.3 14.4-3.4.7Z"],
  comic: ["M4 4h7.2v9.2H4Zm7.2 0H20v6.8h-8.8Z", "M11.2 10.8H20V20h-8.8Z", "M4 4h16v16H4Zm7.2 0v16M4 13.2h7.2m0-2.4H20"],
  shaper: ["M10.8 4.2a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2ZM4.5 19.5a6.3 6.3 0 0 1 12.6 0Z", "M15.2 15.8l4.3-4.3 1.7 1.7-4.3 4.3-2.3.5Z", "M10.8 11.4a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2ZM4.5 19.5a6.3 6.3 0 0 1 8.5-5.9m2.2 2.2 4.3-4.3 1.7 1.7-4.3 4.3-2.3.5Z"],
  bg3d: ["M4 7.7L12 12v8.5L4 16.3Zm16 0L12 12v8.5l8-4.2Z", "M12 3.5l8 4.2-8 4.3-8-4.3Z", "M4 7.7L12 3.5l8 4.2v8.6L12 20.5 4 16.3Zm0 0L12 12l8-4.3M12 12v8.5"],
  "studio-assets": ["M3.5 12L12 16.3 20.5 12 12 7.7Z", "M3.5 7.8L12 3.5l8.5 4.3L12 12.1Z", "M3.5 7.8L12 3.5l8.5 4.3L12 12.1Zm0 4.2L12 16.3 20.5 12M3.5 16.2L12 20.5l8.5-4.3"],
  "workspace-team": ["M9 5.6a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2Zm7.5 1a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z", "M3.8 19.4a5.2 5.2 0 0 1 10.4 0Z", "M9 11.8a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2ZM3.8 19.4a5.2 5.2 0 0 1 10.4 0m2.3-7.6a2.6 2.6 0 1 0 0-5.2m3.7 12.8a4.2 4.2 0 0 0-3-4"],
  motion: [
    "M3 3h14v14H3Z",
    "M8 6.5v7l6-3.5Z",
    "M5 3h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 18h10a3 3 0 0 0 3-3V8",
  ],
  brush: [
    "M8 13 18 3q2-2 3 0 1 1-1 4l-9 9Z",
    "M3 20c3-2 0-7 6-7q4 0 3 4-2 5-9 3Z",
    "M8 13l10-10a2.2 2.2 0 0 1 3 3L11 16M8 13q-3 .3-3 3.5T2 20q9 3 9-4Zm3-3 3 3",
    "m11 10 2-2 3 3-2 2Z",
  ],
  write: [
    "M3 20 5 14 16 3 21 8 10 19Z",
    "M13 6l3-3 5 5-3 3ZM3 20l1-4 3 3Z",
    "M3 20 4.7 14.4 16 3a2 2 0 0 1 2.8 0L21 5.2A2 2 0 0 1 21 8L9.6 19.2 3 21ZM13 6l5 5M5 14l5 5m4 2h7",
  ],
  animation: [
    "M3 4h18v16H3Z",
    "M10 7.5v9l6-4.5Z",
    "M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4ZM3 9h3m-3 6h3M18 9h3m-3 6h3",
  ],
  palette: [
    "M12 3a9 9 0 1 0 0 18c3 0 0-5 4-5q6 0 5-5a9 9 0 0 0-9-8Z",
    "M5 15a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm9-6a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z",
    "M12 3a9 9 0 1 0 0 18c3 0 0-5 4-5q6 0 5-5a9 9 0 0 0-9-8ZM6.5 11h.4m3.5-3.5h.4m-3.4 8h.4m7.9-6.7h.4",
    "M5 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm5-3a1.7 1.7 0 1 0 3.4 0A1.7 1.7 0 1 0 10 6Z",
  ],
};

const TASK_GLYPHS: Readonly<Partial<Record<string, string>>> = {
  "/studio/stories": "write", "/studio/brushes": "brush", "/studio/animation": "animation",
  "/studio/motion-webtoon": "motion", "/studio/assets/brushes/new": "palette",
  "/studio/character": "shaper", "/team/people": "workspace-team", "/calendar": "production",
};

const ALIAS: Readonly<Record<string, string>> = {
  "open-cut": "comic", "workspace-home": "home", "shortcut-canvas": "make", "shortcut-character": "shaper",
  "shortcut-bg3d": "bg3d", "shortcut-assets": "studio-assets", "shortcut-virtual-studio": "virtual-studio",
  "shortcut-team": "workspace-team", create: "make", "studio-hub": "studio", "start-create": "studio",
  discover: "explore", "discover-hub": "explore", "discover-inspire": "explore",
  grow: "palette", "learn-prepare": "learn", connect: "community", "connect-manage": "workspace-team",
  "community-hub": "community", "market-hub": "market", "personal-library-hub": "library",
};

export interface SpectrumNavIconProps {
  readonly id: string;
  readonly fallbackIcon: LucideIcon;
  readonly href?: string;
  readonly domain?: SpectrumNavDomain;
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly badge?: boolean;
  readonly bare?: boolean;
  readonly scale?: SpectrumNavScale;
  readonly tone?: "domain" | "on-accent";
  readonly className?: string;
  readonly badgeClassName?: string;
  readonly art?: { readonly id: string; readonly paths: SpectrumGlyph };
}

export function SpectrumNavIcon({
  id, art, fallbackIcon: Fallback, href, domain, size = 18, strokeWidth = 1.8,
  badge = false, bare = false, scale = "md", tone = "domain", className, badgeClassName,
}: SpectrumNavIconProps): ReactElement {
  const d = domain ?? resolveSpectrumNavDomain(id, href);
  const key = art?.id ?? ALIAS[id] ?? (href ? TASK_GLYPHS[href] : undefined) ?? id;
  const g = art?.paths ?? GLYPHS[key];
  const cls = cx("spectrum-nav-svg", tone === "on-accent" && "spectrum-nav-svg--on-accent", className);
  const domAttr = badge && !bare ? undefined : d;

  const svg = g ? (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
      data-spectrum-domain={domAttr} data-spectrum-glyph={key} className={cls}>
      <IconArtwork glyph={key} />
      <path data-duotone-layer="wash" d={g[0]} stroke="none" />
      <path data-duotone-layer="secondary" d={g[1]} stroke="none" />
      {g[3] ? <path data-duotone-layer="trim" d={g[3]} fill="none" stroke="none" /> : null}
      <path data-duotone-layer="primary" d={g[2]} fill="none" />
    </svg>
  ) : (
    <Fallback size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false"
      data-spectrum-domain={domAttr} className={cls} />
  );

  if (!badge || bare) return svg;
  return (
    <span className={cx("spectrum-duotone-icon spectrum-nav-badge", badgeClassName)}
      data-spectrum-domain={d} data-icon-scale={scale}
      data-nav-tone={tone === "on-accent" ? "on-accent" : undefined} aria-hidden="true">
      {svg}
    </span>
  );
}
