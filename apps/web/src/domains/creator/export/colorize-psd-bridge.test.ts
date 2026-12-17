import { describe, expect, it } from "vitest";
import { buildColorizePsdBridgePlan } from "./colorize-psd-bridge";

describe("채색 층 PSD 다리", () => {
  it("자동채색 묶음은 밑색·선화만 분리되고 명암은 없다고 적는다", () => {
    const plan = buildColorizePsdBridgePlan({ autoColorRoles: ["color", "lineart", "background"] });
    expect(plan.canExportLayered).toBe(true);
    expect(plan.layers.find((l) => l.kind === "shading")).toMatchObject({ state: "missing" });
    expect(plan.layers.map((l) => l.kind)).toEqual(["background", "flat-color", "shading", "line"]);
  });

  it("서버 채색 한 장은 합쳐짐으로 적고 층 PSD를 약속하지 않는다", () => {
    const plan = buildColorizePsdBridgePlan({ flatOnly: true });
    expect(plan.canExportLayered).toBe(false);
    expect(plan.layers.find((l) => l.kind === "flat-color")?.state).toBe("merged");
  });

  it("기기 채색 명암이 있을 때만 명암 층이 분리된다", () => {
    const plan = buildColorizePsdBridgePlan({
      autoColorRoles: ["color", "lineart"], deviceShadingSeparated: true,
    });
    expect(plan.separatedCount).toBe(3);
  });
});
