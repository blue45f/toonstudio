import type { PaletteStudioTool } from "./command-palette-types";
import type { ArtworkGlyph } from "./icons/IconArtwork";

type ToolLabel = { readonly glyph: ArtworkGlyph; readonly name: string; readonly tip: string };

export const STUDIO_TOOL_LABELS: Readonly<Record<string, ToolLabel>> = {
  "tool-pen": { glyph: "make", name: "G-pen / Inking brush", tip: "Vary pen pressure to draw lines." },
  "tool-eraser": { glyph: "eraser", name: "Eraser", tip: "Drag over a line to erase it." },
  "tool-fill": { glyph: "fill", name: "Fill", tip: "Tap inside the area to color it." },
  "tool-eyedropper": { glyph: "dropper", name: "Eyedropper", tip: "Pick a color from the artwork." },
  "tool-select": { glyph: "select", name: "Select and move", tip: "Pick an object or balloon and drag it." },
  "tool-lasso": { glyph: "lasso", name: "Lasso selection", tip: "Trace around part of the drawing." },
  "tool-marquee": { glyph: "selectRect", name: "Rectangular selection", tip: "Drag from one corner to the other." },
  "tool-marquee-circle": { glyph: "selectCircle", name: "Circular selection", tip: "Drag to select a circle." },
  "tool-text": { glyph: "bubble", name: "Text and balloons", tip: "Choose a balloon and type the dialogue." },
  "tool-hand": { glyph: "hand", name: "Hand tool", tip: "Hold Space and drag to pan temporarily." },
  "tool-zoom": { glyph: "fit", name: "Zoom", tip: "Change magnification or fit the canvas." },
  "tool-work-panel": { glyph: "panel", name: "Work panel", tip: "Open the panel for the current task." },
  "tool-character-shaper": { glyph: "shaper", name: "3D character studio", tip: "Choose a look and adjust the face and proportions." },
  "tool-layers": { glyph: "studio-assets", name: "Layers", tip: "Reorder layers or adjust how they blend." },
  "tool-puppet-warp": { glyph: "pose", name: "Puppet warp", tip: "Adjust a pose with control points." },
  "tool-lt-convert": { glyph: "bg3d", name: "3D lines and tones", tip: "Turn a 3D scene into lines and tones." },
  "tool-vector-eraser": { glyph: "scissors", name: "Vector eraser", tip: "Erase the line up to an intersection." },
  "tool-screentone": { glyph: "materials", name: "Screentone", tip: "Shade a region with a dot pattern." },
  "tool-3d-mannequin": { glyph: "pose", name: "3D drawing figure", tip: "Set up a pose as a drawing reference." },
  "tool-auto-action": { glyph: "history", name: "Auto actions", tip: "Reuse a sequence of editing steps." },
  "tool-timelapse": { glyph: "animation", name: "Timelapse", tip: "Review how the drawing took shape." },
  "tool-clipping": { glyph: "studio-assets", name: "Clip to layer below", tip: "Keep paint inside the layer beneath it." },
  "tool-reference-layer": { glyph: "references", name: "Reference layer", tip: "Use line art as a guide for filling." },
  "tool-liquify": { glyph: "liquify", name: "Liquify", tip: "Push and reshape parts of an image." },
  "tool-lens-blur": { glyph: "camera", name: "Lens blur", tip: "Soften areas outside the focal plane." },
  "tool-adjustment-layer": { glyph: "lightDark", name: "Adjustment layer", tip: "Adjust colors separately from the original artwork." },
  "tool-export-psd": { glyph: "export", name: "Export PSD", tip: "Review layered Photoshop export settings." },
  "tool-smart-filter": { glyph: "adjustments", name: "Smart filters", tip: "Revisit and adjust image effects." },
  "tool-flip-canvas": { glyph: "flipX", name: "Flip canvas view", tip: "Check the composition in a mirror view." },
  "tool-bg3d": { glyph: "bg3d", name: "3D background studio", tip: "Arrange props, lighting and the camera." },
  "tool-section-cutaway": { glyph: "scissors", name: "3D section cut", tip: "Look inside a room by cutting away a wall." },
  "tool-scene-camera": { glyph: "camera", name: "3D camera bookmarks", tip: "Save a camera angle for another panel." },
  "tool-import-skp": { glyph: "import", name: "Import 3D background", tip: "Review the 3D file import options." },
  "tool-shadow-time": { glyph: "sun", name: "Sunlight and shadows", tip: "Adjust the time of day in a 3D scene." },
  "tool-quick-menu": { glyph: "all-menu", name: "Quick access", tip: "Find frequently used tools in one place." },
  "tool-quick-shape": { glyph: "shapes", name: "Quick shapes", tip: "Clean up hand-drawn shapes." },
  "tool-alpha-lock": { glyph: "lock", name: "Lock transparency", tip: "Paint inside existing pixels." },
  "tool-drawing-assist": { glyph: "ruler", name: "Drawing guides", tip: "Find perspective and symmetry guides." },
  "tool-streamline": { glyph: "brush", name: "Stroke stabilization", tip: "Smooth out a shaky line." },
};

/** Keep both names searchable when switching languages, including the original Korean shortcuts. */
export function localizePaletteStudioTools(tools: readonly PaletteStudioTool[], locale: string): PaletteStudioTool[] {
  const korean = locale.startsWith("ko");
  return tools.map(tool => {
    const copy = STUDIO_TOOL_LABELS[tool.id];
    if (!copy) return tool;
    return {
      ...tool,
      name: korean ? tool.name : copy.name,
      tip: korean ? tool.tip : copy.tip,
      keywords: [...tool.keywords, korean ? copy.name : tool.name],
    };
  });
}
