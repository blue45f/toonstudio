import { STUDIO_TOOL_LABELS } from "./command-palette-tool-labels";
import type { PaletteStudioTool } from "./command-palette-types";
import { ActionIcon } from "./icons/ActionIcon";

export function PaletteToolIcon({ tool, size = 26 }: { readonly tool: PaletteStudioTool; readonly size?: number }) {
  return <ActionIcon icon={tool.icon} glyph={STUDIO_TOOL_LABELS[tool.id]?.glyph} size={size} className="shrink-0" />;
}
