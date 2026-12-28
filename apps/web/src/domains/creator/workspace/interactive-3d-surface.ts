export interface StudioInteractiveThreeDSurfaceState {
  readonly bg3dOpen: boolean;
  readonly characterShaperOpen: boolean;
  readonly dccRouteRequested: boolean;
  readonly mannequinPoserOpen: boolean;
  readonly poserVrmOpen: boolean;
  /** Current URL-owned Studio surface. Routed 3D surfaces are exclusive renderer owners. */
  readonly routedSurface?: string | null;
  /** 원고의 VRM 작업실은 URL로 열고 닫는다. 원고를 거치지 않는 창은 즉시 연다. */
  readonly documentRoute?: boolean;
}

export interface StudioInteractiveThreeDSurfaceAdmission {
  readonly bg3dOpen: boolean;
  readonly characterShaperOpen: boolean;
  readonly mannequinPoserOpen: boolean;
  readonly poserVrmOpen: boolean;
}

const CLOSED_INTERACTIVE_3D_SURFACES: StudioInteractiveThreeDSurfaceAdmission = Object.freeze({
  bg3dOpen: false,
  characterShaperOpen: false,
  mannequinPoserOpen: false,
  poserVrmOpen: false,
});

function admitOnly(
  target: "bg3d" | "character" | "poser",
  state: Pick<
    StudioInteractiveThreeDSurfaceState,
    "bg3dOpen" | "characterShaperOpen" | "poserVrmOpen"
  >,
): StudioInteractiveThreeDSurfaceAdmission {
  return {
    bg3dOpen: target === "bg3d" && state.bg3dOpen,
    characterShaperOpen: target === "character" && state.characterShaperOpen,
    mannequinPoserOpen: false,
    poserVrmOpen: target === "poser" && state.poserVrmOpen,
  };
}

/**
 * Admits interactive 3D surfaces before render. A layout-effect cleanup is too late because
 * mounted WebGL children may already acquire a device or register their focus boundary.
 *
 * URL-owned BG3D/poser/character surfaces are mutually exclusive. During 3D→3D navigation React
 * can briefly carry both the old and new open state; routing decides which renderer is allowed
 * until the route-sync effect retires the stale state.
 */
export function resolveStudioInteractiveThreeDSurfaceAdmission({
  bg3dOpen,
  characterShaperOpen,
  dccRouteRequested,
  mannequinPoserOpen,
  poserVrmOpen,
  routedSurface,
  documentRoute,
}: StudioInteractiveThreeDSurfaceState): StudioInteractiveThreeDSurfaceAdmission {
  if (dccRouteRequested) return CLOSED_INTERACTIVE_3D_SURFACES;

  if (routedSurface === "bg3d" || routedSurface === "character" || routedSurface === "poser") {
    return admitOnly(routedSurface, {
      bg3dOpen,
      characterShaperOpen,
      poserVrmOpen,
    });
  }

  // Canvas and non-3D routes can briefly observe multiple open flags while a route upgrade is
  // pending. Admit exactly one renderer even in that transition frame. Mannequin is route-less,
  // then the two VRM surfaces, then BG3D; a routed owner will take precedence on the next render.
  if (mannequinPoserOpen) {
    return { ...CLOSED_INTERACTIVE_3D_SURFACES, mannequinPoserOpen: true };
  }
  // 메뉴 클릭 직후에는 URL이 3D로 바뀌어도 React가 아직 원고 경로를 보고 있을 수 있다.
  // 여기서 WebGL을 먼저 열면 첫 프레임의 닫기를 원고가 무시하고, 늦은 경로가 작업실을 다시 연다.
  if (documentRoute && (characterShaperOpen || poserVrmOpen)) return CLOSED_INTERACTIVE_3D_SURFACES;
  if (characterShaperOpen) {
    return { ...CLOSED_INTERACTIVE_3D_SURFACES, characterShaperOpen: true };
  }
  if (poserVrmOpen) {
    return { ...CLOSED_INTERACTIVE_3D_SURFACES, poserVrmOpen: true };
  }
  return { ...CLOSED_INTERACTIVE_3D_SURFACES, bg3dOpen };
}
