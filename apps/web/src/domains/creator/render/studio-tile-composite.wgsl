// 입출력은 straight RGBA8, 선택 가중치는 R 채널이다.
struct Params {
  opacity: f32,
  alphaLocked: u32,
};
@group(0) @binding(0) var baseTex: texture_2d<f32>;
@group(0) @binding(1) var sourceTex: texture_2d<f32>;
@group(0) @binding(2) var weightTex: texture_2d<f32>;
@group(0) @binding(3) var resultTex: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(4) var<uniform> params: Params;

@compute @workgroup_size(8, 8)
fn composite(@builtin(global_invocation_id) gid: vec3<u32>) {
  let size = textureDimensions(resultTex);
  if (gid.x >= size.x || gid.y >= size.y) { return; }
  let xy = vec2<i32>(gid.xy);
  let dst = textureLoad(baseTex, xy, 0);
  let src = textureLoad(sourceTex, xy, 0);
  let k = clamp(textureLoad(weightTex, xy, 0).r * params.opacity, 0.0, 1.0);
  var result = dst;
  if (k > 0.0) {
    if (params.alphaLocked != 0u) {
      if (dst.a > 0.0) {
        result = vec4<f32>(mix(dst.rgb, src.rgb, k * src.a), dst.a);
      }
    } else {
      let a = mix(dst.a, src.a, k);
      result = vec4<f32>(0.0);
      if (a > 0.0) {
        result = vec4<f32>(mix(dst.rgb * dst.a, src.rgb * src.a, k) / a, a);
      }
    }
  }
  textureStore(resultTex, xy, result);
}
