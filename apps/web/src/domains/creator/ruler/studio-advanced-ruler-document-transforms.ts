import {
  mirrorStudioConcentricRulerHorizontally,
  mirrorStudioParallelRulerHorizontally,
  mirrorStudioRadialRulerHorizontally,
} from "../workspace/advanced-ruler-guide-snap";
import { mirrorStudioCurveRulerHorizontally, type StudioCurvePoint } from "../workspace/curve-ruler";
import { mirrorStudioFisheyeRulerHorizontally } from "../workspace/fisheye-ruler";
import type { StudioAdvancedRuler, StudioAdvancedRulerDocument } from "../workspace/advanced-ruler-document";

function pointEqual(left: StudioCurvePoint, right: StudioCurvePoint): boolean {
  return left.x === right.x && left.y === right.y;
}

export function mirrorStudioAdvancedRulerDocument(
  document: StudioAdvancedRulerDocument,
  canvasWidth: number
): StudioAdvancedRulerDocument {
  const rulers = document.rulers.map((ruler): StudioAdvancedRuler => {
    if (ruler.type === "curve") {
      const mirrored = mirrorStudioCurveRulerHorizontally(ruler, canvasWidth);
      return mirrored ? {
        ...ruler,
        ...mirrored,
        scope: { ...ruler.scope },
        fixedOffset: -ruler.fixedOffset,
      } : {
        ...ruler,
        scope: { ...ruler.scope },
        p0: { ...ruler.p0 },
        p1: { ...ruler.p1 },
        p2: { ...ruler.p2 },
        p3: { ...ruler.p3 },
      };
    }
    if (ruler.type === "parallel") {
      const mirrored = mirrorStudioParallelRulerHorizontally(ruler, canvasWidth);
      return { ...ruler, ...mirrored, scope: { ...ruler.scope } };
    }
    if (ruler.type === "concentric") {
      const mirrored = mirrorStudioConcentricRulerHorizontally(ruler, canvasWidth);
      return { ...ruler, ...mirrored, scope: { ...ruler.scope } };
    }
    if (ruler.type === "radial") {
      const mirrored = mirrorStudioRadialRulerHorizontally(ruler, canvasWidth);
      return { ...ruler, ...mirrored, scope: { ...ruler.scope } };
    }
    const mirrored = mirrorStudioFisheyeRulerHorizontally(ruler, canvasWidth);
    return { ...ruler, ...mirrored, scope: { ...ruler.scope } };
  });
  return { ...document, rulers };
}

export function areStudioAdvancedRulerDocumentsEqual(
  left: StudioAdvancedRulerDocument,
  right: StudioAdvancedRulerDocument
): boolean {
  if (
    left.version !== right.version ||
    left.activeSnapRulerId !== right.activeSnapRulerId ||
    left.selectedRulerId !== right.selectedRulerId ||
    left.rulers.length !== right.rulers.length
  ) {
    return false;
  }
  return left.rulers.every((ruler, index) => {
    const other = right.rulers[index];
    if (
      !other ||
      ruler.type !== other.type ||
      ruler.id !== other.id ||
      ruler.name !== other.name ||
      ruler.enabled !== other.enabled ||
      ruler.visible !== other.visible ||
      ruler.scope.kind !== other.scope.kind ||
      ruler.scope.groupId !== other.scope.groupId
    ) {
      return false;
    }
    if (ruler.type === "curve" && other.type === "curve") {
      return ruler.snapMode === other.snapMode &&
        ruler.fixedOffset === other.fixedOffset &&
        pointEqual(ruler.p0, other.p0) &&
        pointEqual(ruler.p1, other.p1) &&
        pointEqual(ruler.p2, other.p2) &&
        pointEqual(ruler.p3, other.p3);
    }
    if (ruler.type === "fisheye" && other.type === "fisheye") {
      return ruler.guideFamily === other.guideFamily &&
        ruler.centerX === other.centerX &&
        ruler.centerY === other.centerY &&
        ruler.radius === other.radius &&
        ruler.rotationDeg === other.rotationDeg &&
        ruler.fovDeg === other.fovDeg &&
        ruler.strength === other.strength &&
        ruler.outsidePolicy === other.outsidePolicy;
    }
    if (ruler.type === "parallel" && other.type === "parallel") {
      return ruler.angleDeg === other.angleDeg &&
        ruler.originX === other.originX &&
        ruler.originY === other.originY &&
        ruler.guideSpacing === other.guideSpacing;
    }
    if (ruler.type === "concentric" && other.type === "concentric") {
      return ruler.centerX === other.centerX &&
        ruler.centerY === other.centerY &&
        ruler.guideSpacing === other.guideSpacing &&
        ruler.ellipse?.ratio === other.ellipse?.ratio &&
        ruler.ellipse?.angleDeg === other.ellipse?.angleDeg;
    }
    if (ruler.type === "radial" && other.type === "radial") {
      return ruler.centerX === other.centerX &&
        ruler.centerY === other.centerY;
    }
    return false;
  });
}
