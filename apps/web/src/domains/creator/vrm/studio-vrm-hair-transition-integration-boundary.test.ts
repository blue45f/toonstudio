import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("./StudioVrmAvatarForge.tsx", import.meta.url),
  "utf8",
);

describe("studio VRM hair transition integration boundary", () => {
  it("separates generated-surface identity from original-hair visibility", () => {
    expect(source).toContain("planStudioVrmHairTransition(");
    expect(source).toContain("const hairGeometryIdentity = hairTransition.identity");
    expect(source).toContain("useStudioVrmStableSnapshot(safeState.hair, hairGeometryIdentity)");
    expect(source).toContain("const hideAuthoredHair = shouldHideAuthoredVrmHair(safeState.hair)");
    expect(source).toContain("useStudioVrmStableSnapshot(decoration, JSON.stringify(decoration))");
  });

  it("commits transition state after layout and disposes replaced GPU resources", () => {
    expect(source).toContain("committedHairRef.current = { ...safeState.hair }");
    expect(source).toContain("disposeAvatarForgeObject(hairObject, hairMaterials)");
    expect(source).toContain("useLayoutEffect(() => () => hairSurface?.release(), [hairSurface])");
    expect(source).toContain("return () => disposeAvatarForgeObject(faceObject)");
    expect(source).toContain("<primitive object={hairObject} />");
    expect(source).toContain("return acquireHiddenHair(detectReplaceableHairMeshes(vrm))");
  });
});
