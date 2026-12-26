import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

const page = readStudioCuttoonEditorSource();

describe("Studio causal velocity-pressure integration", () => {
  it("advances one dedicated pressure state from authoritative pointer coordinates", () => {
    expect(page).toContain(
      "const drawingVelocityPressureRef = useRef<StudioVelocityPressureState | null>(null)"
    );
    const start = page.indexOf("function appendFreehandStrokePoint(");
    const end = page.indexOf("api.appendFreehandStrokePoint = appendFreehandStrokePoint;", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    // 재사용하는 입력 객체의 값을 매 샘플마다 채운 뒤 필압 상태를 한 번만 전진시킨다.
    const steps = page.slice(start, end).split(
      "const velocityPressure = advanceStudioBrushVelocityPressure(drawingVelocityPressureRef.current, vpSampleScratch, vpOptionsScratch);",
    );
    expect(steps).toHaveLength(2);
    const [sample, result] = steps;
    expect(sample).toContain("vpSampleScratch.x = pointerSample.clientX;");
    expect(sample).toContain("vpSampleScratch.y = pointerSample.clientY;");
    expect(sample).toContain("vpSampleScratch.timeMs = sampleTimeStamp;");
    expect(sample).toContain("vpSampleScratch.pointerType = pointerSample.pointerType;");
    expect(sample).toContain("vpSampleScratch.pressure = pointerSample.pressure;");
    expect(result).toContain("drawingVelocityPressureRef.current = velocityPressure.state;");
    expect(result).toContain(": velocityPressure.pressure;");
  });

  it("does not let disposable browser predictions advance authoritative width state", () => {
    expect(page).toContain(
      "const authoritativeVelocityPressure = drawingVelocityPressureRef.current"
    );
    expect(page).toContain(
      "drawingVelocityPressureRef.current = authoritativeVelocityPressure"
    );
  });

  it("uses the same family-aware pressure adapter for replace-only raw pen previews", () => {
    expect(page).toContain(
      "const previewPressure = advanceStudioBrushVelocityPressure("
    );
    expect(page).toContain(
      "drawingVelocityPressureRef.current,\n          {\n            x: pointerEvent.clientX"
    );
    expect(page).not.toContain("const previewPressure = resolveBrushPressureSample({");
  });

  it("initializes and releases the state at the same pointer-session boundary", () => {
    expect(page).toContain(
      "drawingVelocityPressureRef.current = initializeStudioBrushVelocityPressure("
    );
    expect(page).toContain("drawingVelocityPressureRef.current = null;");
  });
});
