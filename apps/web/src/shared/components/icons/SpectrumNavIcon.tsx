import type { LucideIcon } from "lucide-react";
import type { ReactElement } from "react";
import { cx } from "@/shared/lib/cx";
import { resolveSpectrumNavDomain, type SpectrumNavDomain } from "./spectrum-nav-domain";
import "./spectrum-nav-icon.css";

export type { SpectrumNavDomain } from "./spectrum-nav-domain";
export type SpectrumNavScale = "sm" | "md" | "lg";

type TriGlyph = readonly [string, string, string];

const GLYPHS: Readonly<Record<string, TriGlyph>> = {
  home: ["m3 11 9-7 9 7v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z", "M3 11 12 4l9 7v2l-9-6-9 6Zm7 10v-5a2 2 0 0 1 4 0v5Z", "m3 11 9-7 9 7M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9m-9 11v-5a2 2 0 0 1 4 0v5"],
  make: ["M5 3h8l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "m11 16 1-4 6.4-6.4a2 2 0 0 1 2.8 2.8L15 15Zm-4 2h3v2H7Z", "M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2m-10 1h4m0-2 1-4 6.4-6.4a2 2 0 0 1 2.8 2.8L15 15Z"],
  studio: ["M4 8h16a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1Z", "M3 9h18v4H3Zm7 3h4v4h-4Z", "M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h7m4 0h7m-11 0v2a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-2M5 8h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z"],
  explore: ["M3 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z", "m11 9 1.2-3 1.2 3 3 1.2-3 1.2-1.2 3-1.2-3L8 10.2Zm6 0a5 5 0 0 1 0 10-5 5 0 0 1 0-10Z", "M8 17H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2m0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm3.5 8.5L23 20"],
  market: ["M3 7h18l-1 12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z", "M3 7h18l-.4 4H3.4ZM12 12l.9 2.1 2.1.9-2.1.9L12 18l-.9-2.1-2.1-.9 2.1-.9Z", "M3 7h18l-1 12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2L3 7Zm5 2V6a4 4 0 0 1 8 0v3m-4 3 .9 2.1 2.1.9-2.1.9L12 18l-.9-2.1-2.1-.9 2.1-.9Z"],
  community: ["M4 4h11a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H9l-5 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 2-3Z", "M18 8h1a3 3 0 0 1 3 3v5a3 3 0 0 1-2 3v2l-4-2h-3a3 3 0 0 1-3-3v-1h5a3 3 0 0 0 3-3Z", "M8 9h4m-6 3h8m4-3h1a3 3 0 0 1 3 3v4a3 3 0 0 1-2 3v2l-4-2h-3m-8-4-3 3v-4l-.2-.5V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3Z"],
  learn: ["M3 6c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1Z", "M16 5.5h3v7l-1.5-1.2-1.5 1.2ZM3 17c3-1 6-1 9 1 3-2 6-2 9-1v2c-3-1-6-1-9 1-3-2-6-2-9-1Z", "M3 6c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1Zm9 1v13m4-14v6l1.5-1 1.5 1V6M6 10h3m-3 3h3"],
  "virtual-studio": ["M3.5 6.5l5.5-2 6 2 5.5-2v12.8l-5.5 2-6-2-5.5 2Z", "M12 7.2a2.6 2.6 0 0 1 2.6 2.6c0 2-2.6 4.7-2.6 4.7s-2.6-2.7-2.6-4.7A2.6 2.6 0 0 1 12 7.2Z", "M3.5 6.5l5.5-2 6 2 5.5-2v12.8l-5.5 2-6-2-5.5 2Zm5.5-2v12.8m6-10.8v12.8"],
  production: ["M3 6h18v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z", "M3 7h18v4H3Zm13 7 1 1-5 5-3-3 1-1 2 2Z", "M7 3v5m10-5v5M3 11h18M5 6h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm4 10 2 2 4-4"],
  publish: ["M4.2 8.2L12 4l7.8 4.2v7.6L12 20l-7.8-4.2Z", "M12 12l7.8-3.8L12 4 4.2 8.2Z", "M19.8 11.2V8.2L12 4 4.2 8.2v7.6L12 20l2.2-1.2M4.2 8.2L12 12l7.8-3.8M12 12v8m3.4-2.4l1.7 1.7 3.4-3.6"],
  "all-menu": ["M3 4h18v16H3Z", "M5 6h5v5H5Zm9 7h5v5h-5Z", "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 4h2m4 0h2m-8 4h2m4 0h2m-8 4h2m4 0h2"],
  rest: ["M4.5 10h11.5v4.5a5 5 0 0 1-5 5H9.5a5 5 0 0 1-5-5Z", "M6 12h8.5v2.2a3.3 3.3 0 0 1-3.3 3.3H9.3A3.3 3.3 0 0 1 6 14.2Z", "M4.5 10h11.5v4.5a5 5 0 0 1-5 5H9.5a5 5 0 0 1-5-5Zm11.5 1h1.8a2.5 2.5 0 0 1 0 5H16M7.8 6.8V4.8m4.2 2V4.8"],
  personal: ["M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2h6.2a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2Z", "M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2H3.8Z", "M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2h6.2a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2Zm0 2.5h16.4"],
  library: ["M4.5 4.5h3.5v15H4.5Zm5 0h3.5v15H9.5Z", "M14.5 5.2l3.4-.7 2.3 14.4-3.4.7Z", "M4.5 4.5h3.5v15H4.5Zm5 0h3.5v15H9.5Zm5 .7 3.4-.7 2.3 14.4-3.4.7Z"],
  comic: ["M4 4h7.2v9.2H4Zm7.2 0H20v6.8h-8.8Z", "M11.2 10.8H20V20h-8.8Z", "M4 4h16v16H4Zm7.2 0v16M4 13.2h7.2m0-2.4H20"],
  shaper: ["M10.8 4.2a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2ZM4.5 19.5a6.3 6.3 0 0 1 12.6 0Z", "M15.2 15.8l4.3-4.3 1.7 1.7-4.3 4.3-2.3.5Z", "M10.8 11.4a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2ZM4.5 19.5a6.3 6.3 0 0 1 8.5-5.9m2.2 2.2 4.3-4.3 1.7 1.7-4.3 4.3-2.3.5Z"],
  bg3d: ["M4 7.7L12 12v8.5L4 16.3Zm16 0L12 12v8.5l8-4.2Z", "M12 3.5l8 4.2-8 4.3-8-4.3Z", "M4 7.7L12 3.5l8 4.2v8.6L12 20.5 4 16.3Zm0 0L12 12l8-4.3M12 12v8.5"],
  "studio-assets": ["M3.5 12L12 16.3 20.5 12 12 7.7Z", "M3.5 7.8L12 3.5l8.5 4.3L12 12.1Z", "M3.5 7.8L12 3.5l8.5 4.3L12 12.1Zm0 4.2L12 16.3 20.5 12M3.5 16.2L12 20.5l8.5-4.3"],
  "workspace-team": ["M9 5.6a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2Zm7.5 1a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z", "M3.8 19.4a5.2 5.2 0 0 1 10.4 0Z", "M9 11.8a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2ZM3.8 19.4a5.2 5.2 0 0 1 10.4 0m2.3-7.6a2.6 2.6 0 1 0 0-5.2m3.7 12.8a4.2 4.2 0 0 0-3-4"],
};

const ALIAS: Readonly<Record<string, string>> = {
  "workspace-home": "home", "shortcut-canvas": "make", "shortcut-character": "shaper",
  "shortcut-bg3d": "bg3d", "shortcut-assets": "studio-assets", "shortcut-virtual-studio": "virtual-studio",
  "shortcut-team": "workspace-team", create: "studio", "studio-hub": "studio", "start-create": "studio",
  discover: "explore", "discover-hub": "explore", "discover-inspire": "explore",
  grow: "learn", "learn-prepare": "learn", connect: "workspace-team", "connect-manage": "workspace-team",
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
}

export function SpectrumNavIcon({
  id, fallbackIcon: Fallback, href, domain, size = 18, strokeWidth = 1.65,
  badge = false, bare = false, scale = "md", tone = "domain", className, badgeClassName,
}: SpectrumNavIconProps): ReactElement {
  const d = domain ?? resolveSpectrumNavDomain(id, href);
  const key = ALIAS[id] ?? id;
  const g = GLYPHS[key];
  const cls = cx("spectrum-nav-svg", tone === "on-accent" && "spectrum-nav-svg--on-accent", className);
  const domAttr = badge && !bare ? undefined : d;

  const svg = g ? (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
      data-spectrum-domain={domAttr} data-spectrum-glyph={key} className={cls}>
      <path data-duotone-layer="wash" d={g[0]} stroke="none" />
      <path data-duotone-layer="secondary" d={g[1]} stroke="none" />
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
