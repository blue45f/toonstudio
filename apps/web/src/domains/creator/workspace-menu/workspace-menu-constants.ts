import {
  Hand,
  Keyboard,
  LayoutPanelTop,
  MessageCircle,
  MousePointer2,
  Palette,
  PanelLeft,
  PanelsTopLeft,
  PencilLine,
  PenTool,
  Scan,
  ScanSearch,
  Send,
  Smartphone,
  SunMedium,
  Tablet,
  type LucideIcon,
} from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { studioWorkspaceSearchAliases } from "../project/workspace-recommendation";
import {
  STUDIO_PRO_COMIC_PALETTE_PRIORITY,
  STUDIO_WORKSPACE_NAME_MAX_LENGTH,
  type StudioCustomWorkspace,
  type StudioDefaultWorkspace,
  type StudioDefaultWorkspaceId,
  type StudioWorkspaceDeviceKind,
  type StudioWorkspaceLayout,
  type StudioWorkspaceSaveResult,
} from "../studio-workspaces";
import { STUDIO_QUICK_ACTION_PRESENTATION } from "../workspace/quick-action-presentation";
import { studioSearchTextMatches } from "../workspace/search-text";

export interface StudioWorkspaceSearchEntry {
  readonly id?: string;
  readonly name: string;
  readonly description?: string;
}

export interface WorkspaceMenuMessages {
  readonly emptyNoBuiltinMatch: string;
  readonly emptyNoSavedGuide: string;
  readonly emptyNoSavedTitle: string;
  readonly emptyNoCustomMatch: string;
  readonly builtinCannotEdit: string;
  readonly limitReached: string;
}

export const DEFAULT_WORKSPACE_ICONS: Record<StudioDefaultWorkspaceId, LucideIcon> = {
  storyboard: LayoutPanelTop,
  lineart: PenTool,
  coloring: Palette,
  lettering: MessageCircle,
  review: ScanSearch,
  publish: Send,
  "pro-comic": PanelsTopLeft,
  "quick-sketch": PencilLine,
  "csp-migration": PanelLeft,
  "pen-display": Tablet,
  "mobile-draw": Smartphone,
  "photo-edit": SunMedium,
  "vector-design": PenTool,
  "slides-deck": LayoutPanelTop,
  animation: LayoutPanelTop,
  "pose-3d": Scan,
};

export const DEVICE_KIND_LABELS: Record<StudioWorkspaceDeviceKind, string> = {
  "pen-display": "펜 디스플레이",
  mobile: "모바일",
  keyboard: "키보드",
  mouse: "마우스",
  touch: "터치",
};
export const DEVICE_KIND_ICONS: Record<StudioWorkspaceDeviceKind, LucideIcon> = {
  "pen-display": Tablet,
  mobile: Smartphone,
  keyboard: Keyboard,
  mouse: MousePointer2,
  touch: Hand,
};

export const INSPECTOR_PRIMARY_LABELS: Record<
  StudioWorkspaceLayout["inspector"]["primary"],
  string
> = {
  properties: "대상 속성",
  layers: "레이어",
  document: "문서 설정",
  publish: "작품 정보",
};

export const PRO_COMIC_PALETTE_LABELS: Record<
  (typeof STUDIO_PRO_COMIC_PALETTE_PRIORITY)[number],
  string
> = {
  "tool-properties": "도구 속성",
  layers: "레이어",
  pages: "페이지",
  "materials-quick-access": "소재·빠른 실행",
};

export const QUICK_ACTION_PREVIEW = STUDIO_QUICK_ACTION_PRESENTATION;

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "a[href]",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export const WORKSPACE_SEARCH_THRESHOLD = 8;
export const RECENT_WORKSPACE_LIMIT = 2;
const COPY_SUFFIX = " 사본";
export const AUXILIARY_TEXT_CLASS = "text-xs";
export const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 focus-visible:ring-offset-2 focus-visible:ring-offset-panel";
export class StudioWorkspaceOwnerChangedError extends Error {}

export function matchesStudioWorkspaceQuery(
  workspace: StudioWorkspaceSearchEntry,
  query: string,
): boolean {
  return studioSearchTextMatches(query, [
    workspace.name,
    workspace.description,
    ...(workspace.id ? studioWorkspaceSearchAliases(workspace.id) : []),
  ]);
}

export function createStudioWorkspaceCopyName(name: string): string {
  const suffixLength = Array.from(COPY_SUFFIX).length;
  const maximumBaseLength = STUDIO_WORKSPACE_NAME_MAX_LENGTH - suffixLength;
  const base = Array.from(name.trim()).slice(0, maximumBaseLength).join("").trim();
  return `${base || "작업공간"}${COPY_SUFFIX}`;
}

function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.closest("[hidden]") && element.getAttribute("aria-hidden") !== "true",
  );
}

export function trapTabKey(event: ReactKeyboardEvent<HTMLElement>, root: HTMLElement | null) {
  if (event.key !== "Tab" || !root) return;
  const focusable = focusableElements(root);
  if (focusable.length === 0) {
    event.preventDefault();
    root.focus({ preventScroll: true });
    return;
  }
  const first = focusable[0];
  const last = focusable.at(-1);
  const active = globalThis.document?.activeElement;
  if (event.shiftKey && (active === first || !root.contains(active))) {
    event.preventDefault();
    last?.focus({ preventScroll: true });
  } else if (!event.shiftKey && (active === last || !root.contains(active))) {
    event.preventDefault();
    first?.focus({ preventScroll: true });
  }
}

export type StudioWorkspacePersistenceSnapshot = Pick<
  StudioWorkspaceSaveResult,
  "status" | "failure"
>;

export type StudioResolvedWorkspace = StudioDefaultWorkspace | StudioCustomWorkspace;
