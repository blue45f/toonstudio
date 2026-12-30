import type { ArtStylePack } from "@toonstudio/studio-project-model/character-art-style";
import { encodePublishRasterPng } from "../wasm64/publish-continuity-resilience/publish-raster-png";
import type { AvatarForgeState } from "./studio-vrm-avatar-forge";
import { buildGeneratedHairParts } from "./studio-vrm-avatar-forge-hair-layers";
import { hexToRgb } from "./studio-vrm-costume";
import type { StudioVrmExportMaterial, StudioVrmExportSceneSnapshot } from "./studio-vrm-export-plan";
import { webtoonTop } from "./studio-vrm-webtoon-tailoring";
import { STUDIO_VRM_HUMANOID_MATERIALS as slot } from "./studio-vrm-humanoid-materials";

type Color = readonly [number, number, number];
type Paint = (u: number, v: number) => Color;
const white: Color = [1, 1, 1];
const ink: Color = [0.105, 0.075, 0.14];
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function rgb(hex: string): Color {
  const { r, g, b } = hexToRgb(hex);
  return [r, g, b];
}

function mix(a: Color, b: Color, amount: number): Color {
  const t = clamp(amount);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function raster(width: number, height: number, paint: Paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint((x + 0.5) / width, (y + 0.5) / height);
      const i = 4 * (width * y + x);
      data[i] = 255 * r;
      data[i + 1] = 255 * g;
      data[i + 2] = 255 * b;
      data[i + 3] = 255;
    }
  }
  return encodePublishRasterPng(data, width, height);
}

function paintEyes(hue: Color, sharp: boolean): Paint {
  const light = mix(hue, [0.97, 0.9, 0.83], 0.38);
  const dark = mix(ink, hue, 0.24);
  return (u, v) => {
    // The two eye islands are mirrored in geometry. Keep the light source on one side.
    const x = ((u % 0.5) - 0.25) / 0.23 * (u < 0.5 ? 1 : -1);
    const y = (v - 0.5) / 0.48;
    const r = Math.hypot(x, y);
    const shine = Math.hypot(x - 0.34, y - 0.34);
    const ray = Math.cos(15 * Math.atan2(y, x) + 5 * r);
    const pool = clamp((0.34 - y) * (sharp ? 0.96 : 1.27));
    let color = mix(dark, hue, pool * (0.76 + 0.09 * ray));
    color = mix(color, light, clamp(1 - 5.5 * Math.abs(r - 0.7)) * pool * 0.9);
    color = mix(color, ink, clamp((r - 0.8) * 9) + clamp((y - 0.35) * 3) * 0.75);
    color = mix(color, ink, clamp((0.48 - Math.hypot(x, y - 0.05)) * 18));
    color = mix(color, white, (sharp ? 0.67 : 1) * clamp(1 - (shine - 0.15) * 18));
    return mix(color, white, clamp(1 - (Math.hypot(x + 0.47, y + 0.51) - 0.06) * 28));
  };
}

/** The eye whites and lips share a small atlas. Details move with the actual expression mesh. */
function paintFeatures(u: number, v: number): Color {
  if (v >= 0.5) {
    const x = Math.abs((u % 0.5 - 0.24) / 0.22);
    const y = (v - 0.75) / 0.23;
    const radius = x ** 1.6 + Math.abs(y) ** 1.6;
    const shade = clamp(1.9 * (y - 0.28) + x * 0.36);
    const sclera = mix([1, 0.971, 0.965], [0.658, 0.605, 0.7], shade * 0.82);
    return mix(sclera, [0.41, 0.209, 0.24], clamp((radius - 0.81) * 6) * (y < 0 ? 0.52 : 0.81));
  }
  const x = (u - 0.5) / 0.48;
  const y = (v - 0.25) / 0.23;
  const edge = clamp((Math.abs(x) ** 1.6 + Math.abs(y) ** 1.6 - 0.66) * 4);
  const tongue = clamp(1.34 - Math.hypot(x * 1.7, (y + 0.83) * 1.98));
  const inner = mix([0.356, 0.076, 0.133], [0.963, 0.45, 0.466], tongue);
  const teeth = clamp((y - 0.38 + 0.1 * x * x) * 11) * clamp((0.72 - Math.abs(x)) * 7);
  return mix(mix(inner, [1, 0.892, 0.82], teeth), [0.626, 0.151, 0.214], edge);
}

const freckles = [[0.35, -0.35], [0.46, -0.39], [0.51, -0.33], [0.61, -0.39], [0.31, -0.42]];
function paintSkin(state: AvatarForgeState, sharp: boolean): Paint {
  const accents = state.faceAccents?.filter(({ enabled }) => enabled) ?? [];
  const blush = accents.find(({ id }) => id === "blush");
  const specks = accents.find(({ id }) => id === "freckles");
  const mole = accents.find(({ id }) => id === "beauty-mark");
  const rose = blush ? rgb(blush.color) : [1, 0.65, 0.7] as const;
  const freckle = specks && rgb(specks.color);
  const mark = mole && rgb(mole.color);
  return (u, v) => {
    if (u > 0.55 || v < 0.7) return white;
    const phi = 2 * Math.PI * u / 0.55;
    const theta = (1 - v) * Math.PI / 0.3;
    const x = -Math.cos(phi) * Math.sin(theta);
    const y = Math.cos(theta);
    if (Math.sin(phi) < 0) return white;
    const dx = Math.abs(x);
    const cheek = clamp(1 - ((dx - 0.48) / 0.35) ** 2 - ((y + 0.365) / 0.18) ** 2);
    const nose = clamp(1 - (x / 0.089) ** 2 - ((y + 0.377) / 0.073) ** 2);
    const tip = clamp(1.75 - Math.hypot((x - 0.016) / 0.035, (y + 0.41 - x * 0.24) / 0.013));
    const lip = clamp(1 - (x / 0.156) ** 2 - ((y + 0.595) / 0.035) ** 2);
    const shadow = clamp(1 - ((dx - 0.44) / 0.29) ** 2 - (y / 0.081) ** 2);
    let color = mix(white, rose, cheek ** 2 * (blush?.intensity ?? (sharp ? 0.05 : 0.17)));
    color = mix(color, [0.91, 0.6, 0.58], 0.19 * nose + 0.21 * shadow + 0.32 * lip);
    color = mix(color, [0.58, 0.24, 0.28], 0.48 * tip);
    if (specks && freckle && cheek > 0) {
      for (const [px, py] of freckles) {
        color = mix(color, freckle, specks.intensity * clamp(2 - 80 * Math.hypot(dx - px, y - py)));
      }
    }
    if (mark && mole) color = mix(color, mark, mole.intensity * clamp(2 - 68 * Math.hypot(x - 0.54, y + 0.33)));
    return color;
  };
}

function hairAtlas(state: AvatarForgeState, style: ArtStylePack) {
  const parts = buildGeneratedHairParts(state);
  if (!parts.length) return;
  const { shine, tipColor } = state.hair;
  const tip = rgb(tipColor);
  const spec = style.look.specular;
  const sections = parts.map(({ role, baseColor }) => ({
    root: rgb(baseColor),
    end: role === "cap" ? 0.06 : role === "bang" ? 0.29 : 0.6,
    locks: role === "cap" ? 27 : role === "back" ? 15 : 4,
    center: role === "cap" ? 0.53 : spec.center,
  }));
  // One island per hair part, in the same order as the skinned mesh. The high V edge is the root.
  return raster(192, Math.min(768, 32 * sections.length), (u, v) => {
    const index = Math.floor(v * sections.length);
    const { root, end, locks, center } = sections[index];
    const t = 1 - (v * sections.length - index);
    const s = (u * locks + 0.055 * Math.sin(5 * t + u * 17)) * 2 * Math.PI;
    const wave = Math.sin(s);
    const groove = Math.pow(0.5 + wave * 0.5, 6);
    const band = clamp(1 - Math.abs(t - center - 0.041 * Math.cos(u * locks * 2.1) - 0.03 * wave)
      / Math.max(0.04, spec.width * 0.8));
    const rootShadow = 0.23 * clamp(1 - t * 3);
    const color = mix(root, tip, end * clamp((t - 0.35) / 0.65) ** 1.5);
    const strand = mix(color, ink, rootShadow + 0.2 * groove + 0.11 * clamp(Math.sin(s * 0.5)));
    const ribbon = band > 0.35 ? (0.39 + 0.61 * band) * (0.83 - 0.26 * wave) : 0;
    const lit = mix(strand, white, shine * spec.strength * (0.085 + 1.52 * ribbon));
    const step = (value: number) => Math.round(value * 63) / 63;
    return [step(lit[0]), step(lit[1]), step(lit[2])];
  });
}

/** Append opaque PNGs so VRM thumbnail and existing material indices remain stable. */
export function paintWebtoonPortrait(
  snapshot: StudioVrmExportSceneSnapshot, state: AvatarForgeState, style: ArtStylePack, iris?: string,
): StudioVrmExportSceneSnapshot {
  const images = [...(snapshot.images ?? [])];
  const textures = [...(snapshot.textures ?? [])];
  const materials = [...(snapshot.materials ?? [])];
  function texture(name: string, bytes: Uint8Array) {
    const source = images.push({ name, mimeType: "image/png", bytes }) - 1;
    return textures.push({ source }) - 1;
  }
  const sharp = style.id === "kr-webtoon-action";
  const small = style.id === "sd-chibi";
  const line = small ? 0.00105 : sharp ? 0.00075 : 0.00054;
  const toon = 1 - style.look.ramp.softness * 0.35;
  const finish = (id: number, changes: Omit<StudioVrmExportMaterial, "mtoon">,
    mtoon: NonNullable<StudioVrmExportMaterial["mtoon"]>) => {
    const base = materials[id];
    materials[id] = { ...base, ...changes, mtoon: {
      ...base.mtoon, outlineColorFactor: [0.047, 0.022, 0.038], ...mtoon,
    } };
  };
  finish(slot.skin, { baseColorTexture: texture("Complexion", raster(512, 512, paintSkin(state, sharp))) },
    { outlineWidthFactor: line, shadingToonyFactor: toon, shadingShiftFactor: 0.09 });
  finish(slot.brow, { baseColorFactor: [0.029, 0.014, 0.023, 1] }, { shadeColorFactor: [0.018, 0.008, 0.017] });
  const features = texture("Expression", raster(192, 160, paintFeatures));
  finish(slot.mouth, { baseColorFactor: [1, 1, 1, 1], baseColorTexture: features },
    { shadeColorFactor: [0.27, 0.015, 0.03], shadingShiftFactor: 0.18 });
  finish(slot.eyeWhite, { baseColorFactor: [1, 1, 1, 1], baseColorTexture: features },
    { shadeColorFactor: [0.78, 0.72, 0.78] });
  const eyeColor = iris && /^#[0-9a-f]{6}$/i.test(iris) ? rgb(iris) : mix(rgb(state.hair.tipColor), rgb(state.hair.baseColor), 0.35);
  finish(slot.iris, {
    baseColorFactor: [1, 1, 1, 1],
    baseColorTexture: texture("Iris", raster(128, 64, paintEyes(eyeColor, sharp))),
  }, { shadeColorFactor: [0.19, 0.14, 0.19], shadingShiftFactor: 0.25 });
  const hair = hairAtlas(state, style);
  if (hair) {
    const index = texture("Silk", hair);
    for (const [i, material] of materials.entries()) {
      if (i !== slot.hair && !material.name?.startsWith("Hair_")) continue;
      finish(i, { baseColorTexture: index, baseColorFactor: [1, 1, 1, 1] }, {
        outlineWidthFactor: line, shadingToonyFactor: toon, shadingShiftFactor: 0.04,
        ...(style.toon.rim ? {
          parametricRimColorFactor: [0.14, 0.11, 0.17], rimLightingMixFactor: 0.5, parametricRimFresnelPowerFactor: 4,
        } : {}),
      });
    }
  }
  const cloth = { outlineWidthFactor: line, shadingToonyFactor: toon };
  finish(slot.tops, {
    baseColorFactor: [1, 1, 1, 1],
    baseColorTexture: texture("Tailoring", raster(1024, 512, webtoonTop(state, style))),
  }, { ...cloth, shadeColorFactor: sharp ? [0.015, 0.021, 0.037] : [0.53, 0.45, 0.41] });
  finish(slot.bottoms, { baseColorFactor: sharp ? [0.023, 0.035, 0.06, 1] : [0.073, 0.078, 0.123, 1] },
    { ...cloth, shadeColorFactor: [0.015, 0.019, 0.028] });
  finish(slot.shoes, { baseColorFactor: [0.052, 0.035, 0.043, 1] },
    { ...cloth, shadeColorFactor: [0.021, 0.012, 0.017] });
  return { ...snapshot, images, textures, materials };
}
