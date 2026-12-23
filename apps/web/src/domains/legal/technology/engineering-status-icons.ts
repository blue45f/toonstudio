import { BookOpen, CheckCircle2, Circle, CircleDashed, CircleDot, FlaskConical } from "lucide-react";
import type { LucideIcon, LucideProps } from "lucide-react";
import { createElement, forwardRef } from "react";

import type { EngineeringStatus } from "./engineering-story-content";

export const ENGINEERING_STATUS_ICONS: Record<EngineeringStatus, LucideIcon> = {
  live: CheckCircle2,
  configured: CircleDot,
  experimental: FlaskConical,
  documented: BookOpen,
  planned: CircleDashed,
  retired: CircleDashed,
  "reference-only": CircleDot,
};

/** 고르는 목록에서 띠와 같은 색으로 보이는 아이콘. */
function tinted(Icon: LucideIcon, className: string): LucideIcon {
  const Tinted = forwardRef<SVGSVGElement, LucideProps>((props, ref) => createElement(Icon, { ...props, ref, className }));
  Tinted.displayName = "TintedIcon";
  return Tinted;
}

export type EngineeringTone = "good" | "accent" | "warn" | "neutral" | "cool" | "bad" | "faint";

const TONE_TEXT: Record<EngineeringTone, string> = {
  good: "text-good",
  accent: "text-accent",
  warn: "text-warn",
  neutral: "text-fg-3",
  cool: "text-cool",
  bad: "text-bad",
  faint: "text-line-strong",
};

/** 띠 조각의 배경과 그 위에 얹는 글자 색. */
export const ENGINEERING_TONE_BAND: Record<EngineeringTone, string> = {
  good: "bg-good text-canvas",
  accent: "bg-accent text-on-accent",
  warn: "bg-warn text-canvas",
  neutral: "bg-line-strong text-fg",
  cool: "bg-cool text-canvas",
  bad: "bg-bad text-canvas",
  faint: "bg-line text-fg",
};

export const ENGINEERING_STATUS_TONES: Record<EngineeringStatus, EngineeringTone> = {
  live: "good",
  configured: "accent",
  experimental: "warn",
  documented: "neutral",
  planned: "cool",
  retired: "bad",
  "reference-only": "faint",
};

const DOTS = Object.fromEntries(
  (Object.keys(TONE_TEXT) as EngineeringTone[]).map((tone) => [tone, tinted(Circle, `fill-current ${TONE_TEXT[tone]}`)]),
) as Record<EngineeringTone, LucideIcon>;

const STATUS_MENU_ICONS = Object.fromEntries(
  (Object.keys(ENGINEERING_STATUS_ICONS) as EngineeringStatus[]).map((status) => [
    status,
    tinted(ENGINEERING_STATUS_ICONS[status], TONE_TEXT[ENGINEERING_STATUS_TONES[status]]),
  ]),
) as Record<EngineeringStatus, LucideIcon>;

export const engineeringToneDot = (tone: EngineeringTone): LucideIcon => DOTS[tone];
export const engineeringStatusMenuIcon = (status: EngineeringStatus): LucideIcon => STATUS_MENU_ICONS[status];
