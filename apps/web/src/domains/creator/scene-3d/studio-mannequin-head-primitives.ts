import type { StudioMannequinBodyParams, StudioMannequinPrimitiveSpec, StudioMannequinVec3 } from "./studio-mannequin-model";

export type StudioMannequinHeadLandmarkId = "nose" | "rightEye" | "leftEye" | "rightEar" | "leftEar";

/** 얼굴 메시와 포즈 지도의 기준점을 같은 형상 데이터에서 만든다. */
export function buildStudioMannequinHeadPrimitives(
  hu: number,
  { faceWidth = 1, chinLength = 1, eyeScale = 1, noseHeight = 1 }: Pick<StudioMannequinBodyParams, "faceWidth" | "chinLength" | "eyeScale" | "noseHeight">,
): StudioMannequinPrimitiveSpec[] {
  const headLen = hu;
  const vec3 = (x: number, y: number, z: number): StudioMannequinVec3 => [x, y, z];
  return [
    {
      kind: "sphere",
      jointId: "head",
      center: vec3(0, headLen * 0.5, -0.015 * hu),
      radius: headLen * 0.5,
      scale: vec3(0.76 * faceWidth, 1, 0.83),
      materialRole: "body",
    },
    {
      kind: "sphere",
      jointId: "head",
      center: vec3(0, headLen * (0.235 - 0.035 * (chinLength - 1)), headLen * 0.14),
      radius: 0.2 * hu,
      scale: vec3(1.38 * faceWidth, 0.74 * chinLength, 0.7),
      materialRole: "body",
    },
    ...([-1, 1] as const).map((side): StudioMannequinPrimitiveSpec => ({
      kind: "sphere",
      jointId: "head",
      center: vec3(side * 0.205 * hu * faceWidth, headLen * 0.44, headLen * 0.22),
      radius: 0.105 * hu,
      scale: vec3(0.82, 0.72, 0.48),
      materialRole: "body",
    })),
    {
      kind: "sphere",
      jointId: "head",
      landmarkId: "nose",
      center: vec3(0, headLen * 0.52, headLen * (0.42 + 0.025 * (noseHeight - 1))),
      radius: 0.055 * hu,
      scale: vec3(0.52, 0.72, 1.18 * noseHeight),
      materialRole: "landmark",
    },
    ...([-1, 1] as const).map((side): StudioMannequinPrimitiveSpec => ({
      kind: "sphere",
      jointId: "head",
      landmarkId: side < 0 ? "rightEar" : "leftEar",
      center: vec3(side * 0.395 * hu * faceWidth, headLen * 0.52, -0.005 * hu),
      radius: 0.062 * hu,
      scale: vec3(0.42, 0.82, 0.56),
      materialRole: "landmark",
    })),
    ...([-1, 1] as const).map((side): StudioMannequinPrimitiveSpec => ({
      kind: "sphere",
      jointId: "head",
      landmarkId: side < 0 ? "rightEye" : "leftEye",
      center: vec3(side * 0.17 * hu * faceWidth, headLen * 0.59, headLen * 0.385),
      radius: 0.05 * hu * eyeScale,
      scale: vec3(1, 0.66, 0.32),
      materialRole: "eye",
    })),
  ];
}
