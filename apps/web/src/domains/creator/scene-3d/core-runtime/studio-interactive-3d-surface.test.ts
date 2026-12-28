import { describe, expect, it } from "vitest";

import { resolveStudioInteractiveThreeDSurfaceAdmission } from "../../workspace/interactive-3d-surface";

describe("Studio interactive 3D surface admission", () => {
  it("rejects every legacy renderer in the same render that a DCC route takes ownership", () => {
    expect(resolveStudioInteractiveThreeDSurfaceAdmission({
      bg3dOpen: true,
      characterShaperOpen: true,
      dccRouteRequested: true,
      mannequinPoserOpen: true,
      poserVrmOpen: true,
      routedSurface: "bg3d",
    })).toEqual({
      bg3dOpen: false,
      characterShaperOpen: false,
      mannequinPoserOpen: false,
      poserVrmOpen: false,
    });
  });

  it("preserves legacy surface state while the canvas route owns presentation", () => {
    expect(resolveStudioInteractiveThreeDSurfaceAdmission({
      bg3dOpen: true,
      characterShaperOpen: false,
      dccRouteRequested: false,
      mannequinPoserOpen: false,
      poserVrmOpen: false,
      routedSurface: "canvas",
    })).toEqual({
      bg3dOpen: true,
      characterShaperOpen: false,
      mannequinPoserOpen: false,
      poserVrmOpen: false,
    });
  });

  it.each(["character", "poser"] as const)("원고 %s 창은 경로가 적용된 뒤 한 번만 열고 뒤로 가기 중에는 다시 열지 않는다", surface => {
    const closed = { bg3dOpen: false, characterShaperOpen: false, mannequinPoserOpen: false, poserVrmOpen: false };
    const flags = { ...closed, characterShaperOpen: surface === "character", poserVrmOpen: surface === "poser" };
    const open = { ...flags, dccRouteRequested: false, documentRoute: true };
    const admit = resolveStudioInteractiveThreeDSurfaceAdmission;
    expect(admit({ ...open, routedSurface: "canvas" })).toEqual(closed);
    expect(admit({ ...open, routedSurface: surface })).toEqual(flags);
    expect(admit({ ...open, ...closed, routedSurface: surface })).toEqual(closed);
    expect(admit({ ...open, ...closed, routedSurface: "canvas" })).toEqual(closed);
    expect(admit({ ...open, routedSurface: surface })).toEqual(flags);
    expect(admit({ ...open, routedSurface: "canvas", mannequinPoserOpen: true })).toEqual({ ...closed, mannequinPoserOpen: true });
  });

  it("lets the Character Shaper win over the legacy poser before a routed owner commits", () => {
    expect(resolveStudioInteractiveThreeDSurfaceAdmission({
      bg3dOpen: false,
      characterShaperOpen: true,
      dccRouteRequested: false,
      mannequinPoserOpen: false,
      poserVrmOpen: true,
      routedSurface: "canvas",
    })).toEqual({
      bg3dOpen: false,
      characterShaperOpen: true,
      mannequinPoserOpen: false,
      poserVrmOpen: false,
    });
  });

  it("lets the poser route take renderer ownership while stale Character Shaper state retires", () => {
    expect(resolveStudioInteractiveThreeDSurfaceAdmission({
      bg3dOpen: false,
      characterShaperOpen: true,
      dccRouteRequested: false,
      mannequinPoserOpen: true,
      poserVrmOpen: true,
      routedSurface: "poser",
    })).toEqual({
      bg3dOpen: false,
      characterShaperOpen: false,
      mannequinPoserOpen: false,
      poserVrmOpen: true,
    });
  });

  it("gives the route-less mannequin exclusive ownership while its canvas transition commits", () => {
    expect(resolveStudioInteractiveThreeDSurfaceAdmission({
      bg3dOpen: true,
      characterShaperOpen: true,
      dccRouteRequested: false,
      mannequinPoserOpen: true,
      poserVrmOpen: true,
      routedSurface: "canvas",
    })).toEqual({
      bg3dOpen: false,
      characterShaperOpen: false,
      mannequinPoserOpen: true,
      poserVrmOpen: false,
    });
  });

  it("lets the BG3D route own the only renderer during a 3D-to-3D transition", () => {
    expect(resolveStudioInteractiveThreeDSurfaceAdmission({
      bg3dOpen: true,
      characterShaperOpen: false,
      dccRouteRequested: false,
      mannequinPoserOpen: true,
      poserVrmOpen: true,
      routedSurface: "bg3d",
    })).toEqual({
      bg3dOpen: true,
      characterShaperOpen: false,
      mannequinPoserOpen: false,
      poserVrmOpen: false,
    });
  });
});
