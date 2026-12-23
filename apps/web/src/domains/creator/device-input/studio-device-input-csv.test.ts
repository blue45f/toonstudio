import { describe, expect, it } from "vitest";

import { buildStudioDeviceInputCsv } from "./studio-device-input-csv";

describe("device input CSV", () => {
  it("exports actual bindings, unsanitized-device-name safe cells, capability status and BOM", () => {
    const csv = buildStudioDeviceInputCsv({ buttons: { "key:F13": "undo" }, turns: { "cc:7": "opacity" } }, { gamepad: ' =HYPERLINK("test")', midi: "off" });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"button","key:F13","undo"');
    expect(csv).toContain('"turn","cc:7","opacity"');
    expect(csv).toContain('"capability","gamepad","\' =HYPERLINK(""test"")"');
    expect(csv).toContain('"capability","midi","off"');
    expect(csv).not.toContain("hold-eraser");
  });
});
