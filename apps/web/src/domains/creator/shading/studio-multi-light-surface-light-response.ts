import type { StudioMultiLightSurfaceAttenuation, StudioMultiLightSurfaceLight } from "../workspace/multi-light-surface-provider";

/** 다중 광원 오라클과 법선 표본이 함께 쓰는 결정적 벡터 계산이다. */
type Vec3 = readonly [number, number, number];

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function normalize3(x: number, y: number, z: number): Vec3 {
  const length = Math.hypot(x, y, z);
  if (!Number.isFinite(length) || length <= 1e-12) return [0, 0, 1];
  return [x / length, y / length, z / length];
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const amount = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return amount * amount * (3 - 2 * amount);
}

function distanceAttenuation(
  distance: number,
  attenuation: StudioMultiLightSurfaceAttenuation,
): number {
  if (distance >= attenuation.range) return 0;
  const rangeFade = 1 - smoothstep(
    attenuation.range * 0.75,
    attenuation.range,
    distance,
  );
  if (attenuation.kind === "smooth-range") {
    const normalizedDistance = distance / attenuation.range;
    const smooth = Math.max(0, 1 - normalizedDistance * normalizedDistance);
    return smooth * smooth * rangeFade;
  }
  const boundedDistance = Math.max(distance, attenuation.minimumDistance);
  return rangeFade / (boundedDistance * boundedDistance);
}

interface LightSample {
  readonly direction: Vec3;
  readonly radiance: Vec3;
}

function sampleLight(
  light: StudioMultiLightSurfaceLight,
  x: number,
  y: number,
  z: number,
): LightSample {
  if (light.kind === "directional") {
    return {
      direction: light.direction,
      radiance: [
        light.color[0] * light.intensity,
        light.color[1] * light.intensity,
        light.color[2] * light.intensity,
      ],
    };
  }
  const deltaX = light.position[0] - x;
  const deltaY = light.position[1] - y;
  const deltaZ = light.position[2] - z;
  const distance = Math.hypot(deltaX, deltaY, deltaZ);
  if (!Number.isFinite(distance) || distance <= 1e-12) {
    return { direction: [0, 0, 1], radiance: [0, 0, 0] };
  }
  const direction = normalize3(deltaX, deltaY, deltaZ);
  let attenuation = distanceAttenuation(distance, light.attenuation);
  if (light.kind === "spot" && attenuation > 0) {
    const fromLightToSurface: Vec3 = [
      -direction[0],
      -direction[1],
      -direction[2],
    ];
    const coneCosine = fromLightToSurface[0] * light.direction[0]
      + fromLightToSurface[1] * light.direction[1]
      + fromLightToSurface[2] * light.direction[2];
    const cosineInner = Math.cos(light.innerConeDegrees * Math.PI / 180);
    const cosineOuter = Math.cos(light.outerConeDegrees * Math.PI / 180);
    attenuation *= smoothstep(cosineOuter, cosineInner, coneCosine);
  }
  const strength = light.intensity * attenuation;
  return {
    direction,
    radiance: [
      light.color[0] * strength,
      light.color[1] * strength,
      light.color[2] * strength,
    ],
  };
}

function schlickFresnel(baseReflectance: number, viewDotHalf: number): number {
  return baseReflectance
    + (1 - baseReflectance) * Math.pow(1 - viewDotHalf, 5);
}

export function lightResponse(
  light: StudioMultiLightSurfaceLight,
  normal: Vec3,
  x: number,
  y: number,
  z: number,
  albedo: Vec3,
  roughness: number,
  metalness: number,
  diffuseStrength: number,
  specularStrength: number,
): Vec3 {
  const sampled = sampleLight(light, x, y, z);
  const signedNormalDotLight = normal[0] * sampled.direction[0]
    + normal[1] * sampled.direction[1] + normal[2] * sampled.direction[2];
  const normalDotLight = Math.max(0, signedNormalDotLight);
  const artistic = light.artistic;
  // 후면광은 뒷면의 확산 반응, 림광은 시선에 기운 법선의 윤곽빛이다. 둘 다 사용자가 켠 경우에만 더한다.
  const backlight = artistic ? artistic.backlightStrength * Math.max(0, -signedNormalDotLight) : 0;
  const rim = artistic ? artistic.rimStrength * Math.pow(1 - clamp(Math.abs(normal[2]), 0, 1), artistic.rimPower)
    * Math.max(normalDotLight, Math.max(0, -sampled.direction[2])) : 0;
  if (normalDotLight <= 0 && backlight === 0 && rim === 0) return [0, 0, 0];
  const half = normalize3(
    sampled.direction[0],
    sampled.direction[1],
    sampled.direction[2] + 1,
  );
  const normalDotHalf = Math.max(
    0,
    normal[0] * half[0] + normal[1] * half[1] + normal[2] * half[2],
  );
  const viewDotHalf = Math.max(0, half[2]);
  const safeRoughness = Math.max(0.02, roughness);
  const exponent = Math.min(
    2_048,
    Math.max(1, 2 / (safeRoughness * safeRoughness) - 2),
  );
  const normalizedLobe = (exponent + 2) / (2 * Math.PI)
    * Math.pow(normalDotHalf, exponent)
    * normalDotLight;
  const boundedLobe = Math.min(normalDotLight, normalizedLobe);
  const result: [number, number, number] = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1) {
    const boundedAlbedo = clamp(albedo[channel]!, 0, 1);
    const dielectricReflectance = 0.04 * specularStrength;
    const baseReflectance = dielectricReflectance * (1 - metalness)
      + boundedAlbedo * metalness;
    const fresnel = clamp(
      schlickFresnel(baseReflectance, viewDotHalf),
      0,
      1,
    );
    const diffuse = boundedAlbedo
      * diffuseStrength
      * (1 - metalness)
      * (1 - fresnel)
      * normalDotLight;
    const specular = fresnel * boundedLobe * specularStrength;
    const transmission = boundedAlbedo * diffuseStrength * (1 - metalness) * backlight;
    result[channel] = sampled.radiance[channel]! * (diffuse + specular + transmission + rim);
  }
  return result;
}
