import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./studio-vrm-grip-contact-passes.ts", import.meta.url), "utf8");
const editor = readFileSync(new URL("./StudioVrmGripContactRefine.tsx", import.meta.url), "utf8");
const stage = readFileSync(new URL("../bg3d/studio-bg3d-shared-vrm-runtime.ts", import.meta.url), "utf8");

describe("Studio VRM grip contact runtime boundary", () => {
  it("uses per-finger surface contact targets instead of one shared center target", () => {
    expect(source).toContain('from "./studio-vrm-grip-contact-targets"');
    expect(source).toContain("createStudioVrmGripContactTargets({");
    expect(source).toContain("fingertipWorldPositions: endpointWorldPositions");
    expect(source).toContain("fingerOrdinals");
    expect(source).toContain("name: \"Thumb\"");
    expect(source).toContain("createStudioVrmVirtualFingertipProbe({");
    expect(source).toContain("sampleStudioVrmVirtualFingertip(");
    expect(source).toContain("goal: contactPlan.tolerance");
    expect(source).toContain("distanceTo(contactPlan.targets[index]!)");
    expect(source).not.toContain("goal: radius * 2.2 + handSize * 0.4");
    expect(source).not.toContain("distanceTo(target)" );
  });

  it("편집기와 배경은 같은 접촉 계산을 사용하고 계산 모듈은 뷰포트에 의존하지 않는다", () => {
    expect(source).toContain("export function createStudioVrmGripContactPasses(");
    expect(source).not.toMatch(/from "(?:react|@react-three\/fiber)"/u);
    expect(editor).toContain('from "./studio-vrm-grip-contact-passes"');
    expect(editor).toContain("return disabled ? [] : createStudioVrmGripContactPasses(");
    expect(stage).toContain('from "../vrm/studio-vrm-grip-contact-passes"');
    expect(stage).toContain("createStudioVrmGripContactPasses(");
  });
});
