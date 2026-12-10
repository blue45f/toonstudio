export const STUDIO_BG3D_EFFECT_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const HEADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 texel;
vec2 boundedUv(vec2 uv) { return clamp(uv, texel * 0.5, vec2(1.0) - texel * 0.5); }
`;

export const STUDIO_BG3D_DOF_FRAGMENT = HEADER + /* glsl */ `
uniform sampler2D tDepth;
uniform float nearPlane;
uniform float farPlane;
uniform float focusDistance;
uniform float radiusCoefficient;
uniform float maxRadius;
float viewDistance(vec2 uv) { float depth = texture2D(tDepth, uv).r; return nearPlane * farPlane / (farPlane - depth * (farPlane - nearPlane)); }
void main() {
  vec4 center = texture2D(tColor, vUv);
  float distance = viewDistance(vUv);
  float radius = min(maxRadius, radiusCoefficient * abs(distance - focusDistance) / max(distance, 0.0001));
  if (radius < 0.5 || center.a <= 0.0) { gl_FragColor = vec4(center.a > 0.0 ? center.rgb : vec3(0.0), center.a); return; }
  vec3 sum = center.rgb; float coverage = center.a;
  for (int i = 0; i < 24; i++) {
    float seed = float(i) + 0.5;
    float angle = seed * 2.39996323;
    vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(seed / 24.0) * radius * texel;
    vec2 sampleUv = boundedUv(vUv + offset);
    vec4 sampleColor = texture2D(tColor, sampleUv);
    float sampleDistance = viewDistance(sampleUv);
    // 후경 픽셀이 날카로운 전경 색을 과하게 끌어오지 않도록 깊이 불연속을 제한한다.
    float weight = sampleDistance + max(0.02, distance * 0.02) < distance ? 0.05 : 1.0;
    sum += sampleColor.rgb * weight; coverage += sampleColor.a * weight;
  }
  gl_FragColor = vec4(sum / max(coverage, 0.000001) * center.a, center.a);
}
`;

export const STUDIO_BG3D_BLOOM_BLUR_FRAGMENT = HEADER + /* glsl */ `
uniform vec2 direction;
uniform float threshold;
uniform bool extractBright;
void main() {
  vec3 sum = vec3(0.0); float weights = 0.0;
  for (int i = -6; i <= 6; i++) {
    float sampleIndex = float(i);
    float weight = exp(-sampleIndex * sampleIndex / 12.0);
    vec4 color = texture2D(tColor, boundedUv(vUv + direction * texel * sampleIndex / 6.0));
    vec3 energy = color.rgb;
    if (extractBright) {
      vec3 straight = color.a > 0.0 ? color.rgb / color.a : vec3(0.0);
      float luminance = dot(straight, vec3(0.2126, 0.7152, 0.0722));
      energy = color.a > 0.0 ? energy * max(luminance - threshold, 0.0) / max(luminance, 0.000001) : vec3(0.0);
    }
    sum += energy * weight; weights += weight;
  }
  gl_FragColor = vec4(sum / weights, 0.0);
}
`;

export const STUDIO_BG3D_EFFECT_COMPOSITE_FRAGMENT = HEADER + /* glsl */ `
uniform sampler2D tGlow;
uniform float bloomIntensity;
uniform bool gradeEnabled;
uniform float brightness;
uniform float contrast;
uniform float saturation;
void main() {
  vec4 source = texture2D(tColor, vUv);
  if (source.a <= 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 color = source.rgb / source.a;
  if (bloomIntensity > 0.0) color += texture2D(tGlow, vUv).rgb * bloomIntensity;
  if (gradeEnabled) {
    color *= exp2(brightness);
    color = max((color - vec3(0.18)) * contrast + vec3(0.18), vec3(0.0));
    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = max(mix(vec3(luminance), color, saturation), vec3(0.0));
  }
  gl_FragColor = vec4(color * source.a, source.a);
}
`;
