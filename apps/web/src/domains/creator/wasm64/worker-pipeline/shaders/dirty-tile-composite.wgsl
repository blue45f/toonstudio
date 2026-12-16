struct CompositeConfig {
  width: u32,
  height: u32,
  dirty_count: u32,
  opacity_u8: u32,
}

struct DirtyTileRect {
  x: u32,
  y: u32,
  w: u32,
  h: u32,
}

@group(0) @binding(0) var<uniform> cfg: CompositeConfig;
@group(0) @binding(1) var<storage, read> dirty_tiles: array<DirtyTileRect>;
@group(0) @binding(2) var<storage, read> src_pixels: array<u32>;
@group(0) @binding(3) var<storage, read_write> dst_pixels: array<u32>;

fn source_over_u8(dst: u32, src: u32, opacity_u8: u32) -> u32 {
  let sr = src & 0xffu;
  let sg = (src >> 8u) & 0xffu;
  let sb = (src >> 16u) & 0xffu;
  let sa_raw = (src >> 24u) & 0xffu;
  let sa = (sa_raw * opacity_u8 + 127u) / 255u;
  if (sa == 0u) {
    return dst;
  }
  let inv = 255u - sa;
  let dr = dst & 0xffu;
  let dg = (dst >> 8u) & 0xffu;
  let db = (dst >> 16u) & 0xffu;
  let da = (dst >> 24u) & 0xffu;

  let out_r = (sr * sa + dr * inv + 127u) / 255u;
  let out_g = (sg * sa + dg * inv + 127u) / 255u;
  let out_b = (sb * sa + db * inv + 127u) / 255u;
  let out_a = sa + ((da * inv + 127u) / 255u);
  return (out_r & 0xffu) | ((out_g & 0xffu) << 8u) | ((out_b & 0xffu) << 16u) | ((out_a & 0xffu) << 24u);
}

@compute @workgroup_size(8, 8, 1)
fn main_dirty_composite(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.z >= cfg.dirty_count) {
    return;
  }
  let tile = dirty_tiles[gid.z];
  if (gid.x >= tile.w || gid.y >= tile.h) {
    return;
  }
  let px = tile.x + gid.x;
  let py = tile.y + gid.y;
  if (px >= cfg.width || py >= cfg.height) {
    return;
  }
  let idx = py * cfg.width + px;
  dst_pixels[idx] = source_over_u8(dst_pixels[idx], src_pixels[idx], cfg.opacity_u8);
}

struct BlitOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn vs_dirty_blit(@builtin(vertex_index) vid: u32) -> BlitOut {
  var coords = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0),
  );
  let p = coords[vid];
  var out: BlitOut;
  out.pos = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>((p.x + 1.0) * 0.5, 1.0 - (p.y + 1.0) * 0.5);
  return out;
}
