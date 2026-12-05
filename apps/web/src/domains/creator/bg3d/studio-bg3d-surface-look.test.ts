import { describe, expect, it } from "vitest";

import {
  STUDIO_BG3D_SURFACE_LOOK_LIMIT,
  saveStudioBg3dSurfaceLook,
} from "./studio-bg3d-surface-look";

describe("studio-bg3d-surface-look", () => {
  it("색과 재질을 이름으로 저장하고 같은 이름은 갱신한다", () => {
    const ids = ["a", "b"];
    const first = saveStudioBg3dSurfaceLook(
      [],
      { label: "벽돌", color: "#AA1122", materialId: "brick" },
      () => ids.shift() ?? "x",
    );
    expect(first).toEqual([{ id: "a", label: "벽돌", color: "#aa1122", materialId: "brick" }]);
    const second = saveStudioBg3dSurfaceLook(
      first,
      { label: "벽돌", color: "#00ff00", materialId: null },
      () => ids.shift() ?? "x",
    );
    expect(second).toEqual([{ id: "b", label: "벽돌", color: "#00ff00", materialId: null }]);
  });

  it("이름이 없거나 색이 아니면 목록을 그대로 둔다", () => {
    const current = [{ id: "a", label: "흙", color: "#112233", materialId: null }];
    expect(saveStudioBg3dSurfaceLook(current, { label: "  ", color: "#112233", materialId: null }, () => "b")).toBe(current);
    expect(saveStudioBg3dSurfaceLook(current, { label: "물", color: "red", materialId: null }, () => "b")).toBe(current);
  });

  it("상한을 넘으면 가장 오래된 조합을 뺀다", () => {
    let current: readonly { id: string; label: string; color: string; materialId: string | null }[] = [];
    for (let index = 0; index < STUDIO_BG3D_SURFACE_LOOK_LIMIT + 1; index += 1) {
      current = saveStudioBg3dSurfaceLook(
        current,
        { label: `면${index}`, color: "#112233", materialId: null },
        () => `id-${index}`,
      );
    }
    expect(current).toHaveLength(STUDIO_BG3D_SURFACE_LOOK_LIMIT);
    expect(current[0]?.label).toBe("면1");
    expect(current.at(-1)?.label).toBe(`면${STUDIO_BG3D_SURFACE_LOOK_LIMIT}`);
  });
});
