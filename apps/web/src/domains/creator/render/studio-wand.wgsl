struct WandParams {
  seed: vec2<u32>,
  tolerance: f32,
  contiguous: u32,
};
const EMPTY = 0xffffffffu;
@group(0) @binding(0) var sourceTex: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> parents: array<atomic<u32>>;
@group(0) @binding(2) var selectionTex: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(3) var<uniform> params: WandParams;

// 부모 인덱스는 감소만 한다. 경로를 절반씩 줄여 긴 띠의 탐색 비용을 제한한다.
fn findRoot(start: u32) -> u32 {
  var node = start;
  loop {
    let parent = atomicLoad(&parents[node]);
    if (parent == EMPTY || parent == node) {
      node = parent;
      break;
    }
    let grandparent = atomicLoad(&parents[parent]);
    atomicMin(&parents[node], grandparent);
    node = grandparent;
  }
  return node;
}

fn connect(a: u32, b: u32) {
  loop {
    let left = findRoot(a);
    let right = findRoot(b);
    if (left == EMPTY || right == EMPTY || left == right) { break; }
    let higher = max(left, right);
    let result = atomicCompareExchangeWeak(&parents[higher], higher, min(left, right));
    if (result.exchanged) { break; }
  }
}

@compute @workgroup_size(8, 8)
fn initPixels(@builtin(global_invocation_id) gid: vec3<u32>) {
  let size = textureDimensions(sourceTex, 0);
  if (gid.x >= size.x || gid.y >= size.y) { return; }
  let seed = textureLoad(sourceTex, vec2<i32>(params.seed), 0);
  let pixel = textureLoad(sourceTex, vec2<i32>(gid.xy), 0);
  // scanFloodRegionMask와 동일한 8비트 RGBA 제곱 거리.
  let delta = round(pixel * 255.0) - round(seed * 255.0);
  let matches = dot(delta, delta) <= params.tolerance * params.tolerance * 3.0;
  let index = gid.y * size.x + gid.x;
  atomicStore(&parents[index], select(EMPTY, index, matches));
}

@compute @workgroup_size(8, 8)
fn connectPixels(@builtin(global_invocation_id) gid: vec3<u32>) {
  let size = textureDimensions(sourceTex, 0);
  if (gid.x >= size.x || gid.y >= size.y) { return; }
  let index = gid.y * size.x + gid.x;
  if (gid.x > 0u) { connect(index, index - 1u); }
  if (gid.y > 0u) { connect(index, index - size.x); }
}

@compute @workgroup_size(8, 8)
fn emitSelection(@builtin(global_invocation_id) gid: vec3<u32>) {
  let size = textureDimensions(selectionTex);
  if (gid.x >= size.x || gid.y >= size.y) { return; }
  let root = findRoot(gid.y * size.x + gid.x);
  var selected = root != EMPTY;
  if (params.contiguous != 0u) {
    selected = selected && root == findRoot(params.seed.y * size.x + params.seed.x);
  }
  textureStore(selectionTex, vec2<i32>(gid.xy), vec4<f32>(select(0.0, 1.0, selected)));
}
