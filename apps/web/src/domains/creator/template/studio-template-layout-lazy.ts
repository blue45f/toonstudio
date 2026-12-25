import { releaseStudioPanelLinks } from "../workspace/element-links";
import { regenerateStudioTemplateFrames } from "../project/template-gutter-layout";
import type { El } from "../contracts/studio-document";
import type { BgPreset, TemplateSpec } from "../assets/studio-page-templates";
import type { PanelLayoutPreset } from "../canvas/panel-layouts";
import type {
  StudioBackgroundFillPayload,
  StudioCollagePayload,
  StudioTemplateBackgroundControllerOptions,
} from "./studio-template-layout-controller";

export function createLazyStudioTemplateLayoutActions(
  getOptions: () => StudioTemplateBackgroundControllerOptions,
) {
  function regenerateTemplate(tpl: TemplateSpec, gutter: number, currentEls?: El[]): El[] | null {
    const opts = getOptions();
    const els = currentEls ?? opts.elements;
    const nextFrames = regenerateStudioTemplateFrames(tpl, gutter, opts.canvasW);
    if (!nextFrames) return null;
    const removedIds = new Set(els.flatMap((el) => (el.type === "frame" ? [el.id] : [])));
    const nonFrames = releaseStudioPanelLinks(els.filter((el) => el.type !== "frame"), removedIds);
    return [
      ...nextFrames.map((f) => ({ id: opts.uid(), type: "frame" as const, x: f.x, y: f.y, width: f.width, height: f.height })),
      ...nonFrames,
    ];
  }
  function applyBgPreset(p: BgPreset) {
    const opts = getOptions();
    if ((!p.grad && !p.fill) || !opts.markStudioDocumentChanged()) return;
    if (p.grad) opts.setBgGrad(p.grad);
    else if (p.fill) { opts.setBg(p.fill); opts.setBgGrad(null); }
  }
  const load = async () => (await import("./studio-template-layout-controller")).createStudioTemplateLayoutController(getOptions());
  const applyTemplate = async (tpl: TemplateSpec) => (await load()).applyTemplate(tpl);
  const applyPanelLayout = async (layout: PanelLayoutPreset) => (await load()).applyPanelLayout(layout);
  const applyCollage = async (payload: StudioCollagePayload) => (await load()).applyCollage(payload);
  const applyStudioBackgroundFill = async (payload: StudioBackgroundFillPayload) => (await load()).applyStudioBackgroundFill(payload);
  return { regenerateTemplate, applyBgPreset, applyTemplate, applyPanelLayout, applyCollage, applyStudioBackgroundFill };
}
