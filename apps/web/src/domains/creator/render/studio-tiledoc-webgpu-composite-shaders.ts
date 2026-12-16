/**
 * Linear-light RGBA16F compositing and sRGB presentation WGSL shaders for `StudioTileDocWebGpuCompositeConsumer`.
 */

export const STUDIO_TILEDOC_COMPOSITE_SHADER = /* wgsl */ `
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
};

struct CompositeParameters {
  opacity: f32,
  blend_mode: u32,
  _padding: vec2u,
};

@group(0) @binding(0) var previous_texture: texture_2d<f32>;
@group(0) @binding(1) var source_texture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> parameters: CompositeParameters;

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> VertexOutput {
  let positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0),
  );
  let position = positions[vertex_index];
  var output: VertexOutput;
  output.position = vec4f(position, 0.0, 1.0);
  output.uv = vec2f((position.x + 1.0) * 0.5, (1.0 - position.y) * 0.5);
  return output;
}

fn load_clamped(texture: texture_2d<f32>, uv: vec2f) -> vec4f {
  let dimensions = textureDimensions(texture);
  let maximum = vec2i(dimensions) - vec2i(1);
  let coordinate = clamp(vec2i(uv * vec2f(dimensions)), vec2i(0), maximum);
  return textureLoad(texture, coordinate, 0);
}

fn blend_color(backdrop: vec3f, source: vec3f, mode: u32) -> vec3f {
  switch mode {
    case 1u: {
      return backdrop * source;
    }
    case 2u: {
      return 1.0 - (1.0 - backdrop) * (1.0 - source);
    }
    case 3u: {
      let low = 2.0 * backdrop * source;
      let high = 1.0 - 2.0 * (1.0 - backdrop) * (1.0 - source);
      return select(low, high, backdrop >= vec3f(0.5));
    }
    case 4u: {
      return min(backdrop, source);
    }
    case 5u: {
      return max(backdrop, source);
    }
    case 6u: {
      return min(backdrop + source, vec3f(1.0));
    }
    case 7u: {
      return max(backdrop - source, vec3f(0.0));
    }
    case 8u: {
      return abs(backdrop - source);
    }
    case 9u: {
      return backdrop + source - 2.0 * backdrop * source;
    }
    case 10u: {
      let low = 2.0 * backdrop * source;
      let high = 1.0 - 2.0 * (1.0 - backdrop) * (1.0 - source);
      return select(low, high, source >= vec3f(0.5));
    }
    default: {
      return source;
    }
  }
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let previous = load_clamped(previous_texture, input.uv);
  let sampled_source = load_clamped(source_texture, input.uv);
  let backdrop_alpha = clamp(previous.a, 0.0, 1.0);
  let source_alpha = clamp(sampled_source.a * parameters.opacity, 0.0, 1.0);
  let backdrop_straight = select(
    vec3f(0.0),
    previous.rgb / max(backdrop_alpha, 0.000001),
    backdrop_alpha > 0.0,
  );
  let source_straight = sampled_source.rgb;
  let blended = blend_color(backdrop_straight, source_straight, parameters.blend_mode);
  let output_alpha = source_alpha + backdrop_alpha * (1.0 - source_alpha);
  let output_rgb =
    previous.rgb * (1.0 - source_alpha)
    + source_alpha * (
      source_straight * (1.0 - backdrop_alpha)
      + blended * backdrop_alpha
    );
  return vec4f(output_rgb, output_alpha);
}
`;

export const STUDIO_TILEDOC_PRESENTATION_SHADER = /* wgsl */ `
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
};

@group(0) @binding(0) var tile_texture: texture_2d<f32>;

@vertex
fn vs_main(
  @location(0) position: vec2f,
  @location(1) uv: vec2f,
) -> VertexOutput {
  var output: VertexOutput;
  output.position = vec4f(position, 0.0, 1.0);
  output.uv = uv;
  return output;
}

fn load_clamped(texture: texture_2d<f32>, coordinate: vec2i) -> vec4f {
  let dimensions = textureDimensions(texture);
  let maximum = vec2i(dimensions) - vec2i(1);
  return textureLoad(texture, clamp(coordinate, vec2i(0), maximum), 0);
}

fn sample_bilinear(texture: texture_2d<f32>, uv: vec2f) -> vec4f {
  let dimensions = vec2f(textureDimensions(texture));
  let coordinate = uv * dimensions - vec2f(0.5);
  let base = vec2i(floor(coordinate));
  let fraction = fract(coordinate);
  let top_left = load_clamped(texture, base);
  let top_right = load_clamped(texture, base + vec2i(1, 0));
  let bottom_left = load_clamped(texture, base + vec2i(0, 1));
  let bottom_right = load_clamped(texture, base + vec2i(1, 1));
  return mix(
    mix(top_left, top_right, fraction.x),
    mix(bottom_left, bottom_right, fraction.x),
    fraction.y,
  );
}

fn linear_to_srgb_channel(value: f32) -> f32 {
  let safe = max(value, 0.0);
  return select(
    1.055 * pow(safe, 1.0 / 2.4) - 0.055,
    12.92 * safe,
    safe <= 0.0031308,
  );
}

fn linear_to_srgb(value: vec3f) -> vec3f {
  return vec3f(
    linear_to_srgb_channel(value.r),
    linear_to_srgb_channel(value.g),
    linear_to_srgb_channel(value.b),
  );
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4f {
  let linear_premultiplied = sample_bilinear(tile_texture, input.uv);
  let alpha = clamp(linear_premultiplied.a, 0.0, 1.0);
  let straight_linear = select(
    vec3f(0.0),
    linear_premultiplied.rgb / max(alpha, 0.000001),
    alpha > 0.0,
  );
  let encoded = linear_to_srgb(straight_linear);
  return vec4f(encoded * alpha, alpha);
}
`;
