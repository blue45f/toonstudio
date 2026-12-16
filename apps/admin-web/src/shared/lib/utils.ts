import { clsx, type ClassValue } from "clsx";
import { lazy, type ComponentType } from "react";
import { twMerge } from "tailwind-merge";

const koNumberFormatter = new Intl.NumberFormat("ko-KR");

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function keepInlineText(value: string): string {
  return value.replace(/\s+/g, "\u00a0");
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

export function trimTrailingSlashes(pathname: string): string {
  return pathname.replace(/\/+$/u, "");
}

export function formatNumber(n: number): string {
  return koNumberFormatter.format(n);
}

function formatCompactUnit(value: number): string {
  return String(value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, ""));
}

export function formatCount(n: number, locale = "ko"): string {
  if (locale.toLowerCase().startsWith("ko")) {
    if (n >= 1e8) return `${formatCompactUnit(n / 1e8)}억`;
    if (n >= 1e4) return `${formatCompactUnit(n / 1e4)}만`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}천`;
    return String(n);
  }
  return n >= 1e6
    ? `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`
    : n >= 1e3
      ? `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`
      : String(n);
}

export function relativeDate(iso: string, now = new Date(), locale = "ko"): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (days < 0) return iso.slice(0, 10).replace(/-/g, ".");
  return locale.toLowerCase().startsWith("ko")
    ? formatKoreanRelativeDays(days)
    : formatEnglishRelativeDays(days);
}

function formatKoreanRelativeDays(days: number): string {
  if (days === 0) return "오늘";
  if (days === 1) return "어제";
  if (days < 7) return `${days}일 전`;
  if (days < 30) return `${Math.floor(days / 7)}주 전`;
  if (days < 365) return `${Math.floor(days / 30)}개월 전`;
  return `${Math.floor(days / 365)}년 전`;
}

function formatEnglishRelativeDays(days: number): string {
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export async function copyText(text: string): Promise<boolean> {
  if (typeof text !== "string") return false;
  try {
    const clipboard = globalThis.navigator?.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    return copyViaTextarea(text);
  }
  return copyViaTextarea(text);
}

function copyViaTextarea(text: string): boolean {
  const doc = globalThis.document;
  if (!doc?.body || typeof doc.execCommand !== "function") return false;
  const textarea = doc.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("aria-hidden", "true");
  textarea.readOnly = true;
  textarea.style.cssText = "position:fixed;opacity:0;pointer-events:none;width:1px;height:1px";
  try {
    doc.body.appendChild(textarea);
    textarea.select();
    return doc.execCommand("copy") === true;
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyRetry<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
  _chunkId: string,
) {
  return lazy(load);
}
