/**
 * WebGL2 GLSL ES 3.00 RGBA8UI integer FBO dirty-tile compositor shader.
 * Matches WGSL and CPU/WASM integer fixed-point source-over arithmetic bit-for-bit.
 */

export const DIRTY_TILE_VERTEX_GLSL = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const DIRTY_TILE_COMPOSITE_FRAG_GLSL = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D u_dst_tex;
uniform usampler2D u_src_tex;
uniform uint u_opacity_u8;

in vec2 v_uv;
out uvec4 out_rgba;

void main() {
  ivec2 coord = ivec2(gl_FragCoord.xy);
  uvec4 dst = texelFetch(u_dst_tex, coord, 0);
  uvec4 src = texelFetch(u_src_tex, coord, 0);
  uint sa = (src.a * u_opacity_u8 + 127u) / 255u;
  if (sa == 0u) {
    out_rgba = dst;
    return;
  }
  uint inv = 255u - sa;
  uint out_r = (src.r * sa + dst.r * inv + 127u) / 255u;
  uint out_g = (src.g * sa + dst.g * inv + 127u) / 255u;
  uint out_b = (src.b * sa + dst.b * inv + 127u) / 255u;
  uint out_a = sa + ((dst.a * inv + 127u) / 255u);
  out_rgba = uvec4(out_r & 0xffu, out_g & 0xffu, out_b & 0xffu, out_a & 0xffu);
}
`;

export const DIRTY_TILE_BLIT_RGBA8_FRAG_GLSL = `#version 300 es
precision highp float;
precision highp usampler2D;

uniform usampler2D u_tile_tex;
out vec4 out_color;

void main() {
  ivec2 coord = ivec2(gl_FragCoord.xy);
  uvec4 px = texelFetch(u_tile_tex, coord, 0);
  out_color = vec4(px) / 255.0;
}
`;
