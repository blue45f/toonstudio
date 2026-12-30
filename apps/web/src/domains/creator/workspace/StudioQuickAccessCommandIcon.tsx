import { LayoutGrid, Save, Scaling, Shapes, type LucideIcon } from "lucide-react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import type { ArtworkGlyph } from "@/shared/components/icons/IconArtwork";
import type { StudioQuickAccessCommandId } from "../studio-quick-access-integration";
import { STUDIO_QUICK_ACTION_PRESENTATION as actions } from "./quick-action-presentation";

type CommandIcon = readonly [glyph: ArtworkGlyph, icon: LucideIcon];

const icons = new Map<string, CommandIcon>(Object.entries({
  undo: ["undo", actions.undo.Icon],
  redo: ["redo", actions.redo.Icon],
  save: ["save", Save],
  pen: ["make", actions.pen.Icon],
  eraser: ["eraser", actions.eraser.Icon],
  fill: ["fill", actions["advanced-fill"].Icon],
  eyedropper: ["dropper", actions.eyedropper.Icon],
  select: ["select", actions.select.Icon],
  transform: ["transform", Scaling],
  "fit-canvas": ["fit", actions["fit-width"].Icon],
  properties: ["adjustments", actions.properties.Icon],
  duplicate: ["duplicate", actions.duplicate.Icon],
  delete: ["trash", actions.delete.Icon],
  "bring-front": ["studio-assets", actions["bring-front"].Icon],
  "add-bubble": ["bubble", actions["add-bubble"].Icon],
  "quick-mask": ["selectCircle", actions["quick-mask"].Icon],
  "wet-mix": ["wetMix", actions["wet-mix"].Icon],
  "dodge-burn": ["lightDark", actions["dodge-burn"].Icon],
  "correct-current-stroke": ["shapes", Shapes],
} satisfies Record<StudioQuickAccessCommandId, CommandIcon>));

const fallback: CommandIcon = ["all-menu", LayoutGrid];

export function StudioQuickAccessCommandIcon({
  commandId,
  size = 24,
}: {
  readonly commandId: string;
  readonly size?: number;
}) {
  const [glyph, icon] = icons.get(commandId) ?? fallback;
  return <ActionIcon icon={icon} glyph={glyph} size={size} className="shrink-0" />;
}
