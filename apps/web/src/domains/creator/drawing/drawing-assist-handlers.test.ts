/** 고급 자의 스냅을 켜고 끄기. */
import { describe, expect, it, vi } from "vitest";

import { createDefaultStudioDrawingAssistDocument, type StudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { createStudioAdvancedRulerOfType } from "../workspace/advanced-ruler-document";
import { createStudioDrawingAssistHandlers } from "./drawing-assist-handlers";

const VIEWPORT = { canvasWidth: 800, canvasHeight: 600 };

function setup(change: (document: StudioDrawingAssistDocument) => StudioDrawingAssistDocument) {
  let document = change(createDefaultStudioDrawingAssistDocument(VIEWPORT));
  const handlers = createStudioDrawingAssistHandlers({
    canvasW: VIEWPORT.canvasWidth, canvasH: VIEWPORT.canvasHeight, previewStudioDrawingAssistDocument: vi.fn(), clearDrawingAssistPreview: vi.fn(),
    commitStudioDrawingAssistDocument: (update) => { document = update(document); return true; },
  });
  return { handlers, read: () => document };
}
const hidden = (id: string) => ({ ...createStudioAdvancedRulerOfType("radial", { id, name: id, ...VIEWPORT }), visible: false });

describe("setActiveAdvancedRuler", () => {
  it("스냅을 켠 자는 보이게 하고, 다른 자는 그대로 두며, 원근자와 등각 격자는 끈다", () => {
    const { handlers, read } = setup((document) => ({
      ...document,
      perspective: { ...document.perspective, active: true },
      advanced: { ...document.advanced, rulers: [hidden("a"), hidden("b")] },
    }));
    handlers.setActiveAdvancedRuler("b");
    expect(read()).toMatchObject({ perspective: { active: false }, isometric: { active: false }, advanced: { activeSnapRulerId: "b", rulers: [{ id: "a", visible: false }, { id: "b", visible: true }] } });
  });

  it("스냅을 끄면 보이던 자를 숨기지 않는다", () => {
    const { handlers, read } = setup((document) => ({ ...document, advanced: { ...document.advanced, rulers: [{ ...hidden("a"), visible: true }], activeSnapRulerId: "a" } }));
    handlers.setActiveAdvancedRuler(null);
    expect(read().advanced).toMatchObject({ activeSnapRulerId: null, rulers: [{ id: "a", visible: true }] });
  });
});
