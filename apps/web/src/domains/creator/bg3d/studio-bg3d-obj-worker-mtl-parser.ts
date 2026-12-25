/**
 * Internal MTL parser and canonical material builders for the OBJ Worker runtime.
 */

import type {
  StudioBg3dObjWorkerFailureCode,
  StudioBg3dObjWorkerMaterial,
  StudioBg3dObjWorkerTextureBinding,
  StudioBg3dObjWorkerTextureSlot,
} from "./studio-bg3d-obj-worker-protocol";

const TEXTURE_SLOT_ORDER: readonly StudioBg3dObjWorkerTextureSlot[] = [
  "ambient",
  "base-color",
  "specular",
  "emissive",
  "normal",
  "bump",
  "displacement",
  "alpha",
  "reflection",
];
const TEXTURE_DIRECTIVE_SLOT: Readonly<Record<string, StudioBg3dObjWorkerTextureSlot>> = {
  map_ka: "ambient",
  map_kd: "base-color",
  map_ks: "specular",
  map_ke: "emissive",
  norm: "normal",
  map_bump: "bump",
  bump: "bump",
  disp: "displacement",
  map_d: "alpha",
  refl: "reflection",
};
const SUPPORTED_TEXTURE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);
const MAX_LINE_LENGTH = 1024 * 1024;
const DEFAULT_SPECULAR = 0x11 / 0xff;

interface MutableTextureOptions {
  offset: [number, number];
  repeat: [number, number];
  bumpScale: number;
  displacementBias: number;
  displacementScale: number;
}

export interface MutableObjWorkerMaterial {
  readonly name: string;
  readonly sourceMtlPath: string;
  ambient: [number, number, number];
  diffuse: [number, number, number];
  specular: [number, number, number];
  emissive: [number, number, number];
  shininess: number;
  opacity: number;
  readonly textures: Map<StudioBg3dObjWorkerTextureSlot, StudioBg3dObjWorkerTextureBinding>;
}

export interface ObjWorkerMtlParserDeps {
  readonly runtimeError: (code: StudioBg3dObjWorkerFailureCode) => Error;
  readonly canonicalLabel: (value: string, fallback: string) => string;
  readonly extensionOf: (path: string) => string;
  readonly resolveResourceReference: (referrerPath: string, rawReference: string) => string;
}

function parseFinite(value: string, deps: ObjWorkerMtlParserDeps): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw deps.runtimeError("parse-failed");
  return parsed;
}

function parseUnitColor(value: string, deps: ObjWorkerMtlParserDeps): [number, number, number] {
  const tokens = value.trim().split(/\s+/u);
  if (tokens.length < 3) throw deps.runtimeError("parse-failed");
  const color: [number, number, number] = [
    parseFinite(tokens[0] ?? "", deps),
    parseFinite(tokens[1] ?? "", deps),
    parseFinite(tokens[2] ?? "", deps),
  ];
  if (color.some((component) => component < 0 || component > 1)) {
    throw deps.runtimeError("parse-failed");
  }
  return color;
}

function defaultMutableMaterial(name: string, sourceMtlPath: string): MutableObjWorkerMaterial {
  return {
    name,
    sourceMtlPath,
    ambient: [0, 0, 0],
    diffuse: [1, 1, 1],
    specular: [DEFAULT_SPECULAR, DEFAULT_SPECULAR, DEFAULT_SPECULAR],
    emissive: [0, 0, 0],
    shininess: 30,
    opacity: 1,
    textures: new Map(),
  };
}

function textureOptionArity(option: string): number | null {
  if (["-bm", "-clamp", "-blendu", "-blendv", "-cc", "-texres", "-imfchan", "-type"].includes(option)) {
    return 1;
  }
  if (option === "-mm") return 2;
  if (option === "-s" || option === "-o") return 3;
  return null;
}

function parseTextureBinding(
  slot: StudioBg3dObjWorkerTextureSlot,
  value: string,
  sourceMtlPath: string,
  deps: ObjWorkerMtlParserDeps,
): StudioBg3dObjWorkerTextureBinding {
  const tokens = value.trim().split(/\s+/u).filter(Boolean);
  const options: MutableTextureOptions = {
    offset: [0, 0],
    repeat: [1, 1],
    bumpScale: 1,
    displacementBias: 0,
    displacementScale: 1,
  };
  let offset = 0;
  while (offset < tokens.length && (tokens[offset] ?? "").startsWith("-")) {
    const option = (tokens[offset] ?? "").toLowerCase();
    const arity = textureOptionArity(option);
    if (arity === null || offset + arity >= tokens.length) throw deps.runtimeError("parse-failed");
    const values = tokens.slice(offset + 1, offset + arity + 1);
    if (option === "-bm") options.bumpScale = parseFinite(values[0] ?? "", deps);
    else if (option === "-mm") {
      options.displacementBias = parseFinite(values[0] ?? "", deps);
      options.displacementScale = parseFinite(values[1] ?? "", deps);
    } else if (option === "-s") {
      options.repeat = [parseFinite(values[0] ?? "", deps), parseFinite(values[1] ?? "", deps)];
      parseFinite(values[2] ?? "", deps);
    } else if (option === "-o") {
      options.offset = [parseFinite(values[0] ?? "", deps), parseFinite(values[1] ?? "", deps)];
      parseFinite(values[2] ?? "", deps);
    }
    offset += arity + 1;
  }
  const rawReference = tokens.slice(offset).join(" ");
  if (!rawReference) throw deps.runtimeError("missing-resource");
  const resourcePath = deps.resolveResourceReference(sourceMtlPath, rawReference);
  if (!SUPPORTED_TEXTURE_EXTENSIONS.has(deps.extensionOf(resourcePath))) {
    throw deps.runtimeError("missing-resource");
  }
  return {
    slot,
    resourcePath,
    offset: options.offset,
    repeat: options.repeat,
    bumpScale: options.bumpScale,
    displacementBias: options.displacementBias,
    displacementScale: options.displacementScale,
  };
}

export function parseObjWorkerMtlLibrary(
  text: string,
  sourceMtlPath: string,
  materialByName: Map<string, MutableObjWorkerMaterial>,
  maximumMaterials: number,
  deps: ObjWorkerMtlParserDeps,
): void {
  let current: MutableObjWorkerMaterial | null = null;
  let offset = 0;
  while (offset <= text.length) {
    const newline = text.indexOf("\n", offset);
    const end = newline < 0 ? text.length : newline;
    if (end - offset > MAX_LINE_LENGTH) throw deps.runtimeError("parse-failed");
    const line = text.slice(offset, end).trim();
    if (line && !line.startsWith("#")) {
      const separator = line.search(/\s/u);
      const directive = (separator < 0 ? line : line.slice(0, separator)).toLowerCase();
      const value = separator < 0 ? "" : line.slice(separator).trim();
      if (directive === "newmtl") {
        const name = deps.canonicalLabel(value, "material");
        if (materialByName.has(name)) throw deps.runtimeError("material-budget-exceeded");
        current = defaultMutableMaterial(name, sourceMtlPath);
        materialByName.set(name, current);
        if (materialByName.size > maximumMaterials) throw deps.runtimeError("material-budget-exceeded");
      } else if (current) {
        if (directive === "ka") current.ambient = parseUnitColor(value, deps);
        else if (directive === "kd") current.diffuse = parseUnitColor(value, deps);
        else if (directive === "ks") current.specular = parseUnitColor(value, deps);
        else if (directive === "ke") current.emissive = parseUnitColor(value, deps);
        else if (directive === "ns") {
          const shininess = parseFinite(value, deps);
          if (shininess < 0 || shininess > 1_000) throw deps.runtimeError("parse-failed");
          current.shininess = shininess;
        } else if (directive === "d") {
          const opacityToken = value.toLowerCase().startsWith("-halo ")
            ? value.slice("-halo ".length).trim()
            : value;
          const opacity = parseFinite(opacityToken, deps);
          if (opacity < 0 || opacity > 1) throw deps.runtimeError("parse-failed");
          current.opacity = opacity;
        } else if (directive === "tr") {
          const transparency = parseFinite(value, deps);
          if (transparency < 0 || transparency > 1) throw deps.runtimeError("parse-failed");
          current.opacity = 1 - transparency;
        } else {
          const slot = TEXTURE_DIRECTIVE_SLOT[directive];
          if (slot) {
            current.textures.set(
              slot,
              parseTextureBinding(slot, value, sourceMtlPath, deps),
            );
          }
        }
      }
    }
    if (newline < 0) break;
    offset = newline + 1;
  }
}

export function canonicalObjWorkerMaterial(
  material: MutableObjWorkerMaterial,
): StudioBg3dObjWorkerMaterial {
  const textures = [...material.textures.values()].sort(
    (left, right) => TEXTURE_SLOT_ORDER.indexOf(left.slot) - TEXTURE_SLOT_ORDER.indexOf(right.slot),
  );
  return {
    name: material.name,
    sourceMtlPath: material.sourceMtlPath,
    synthesized: false,
    ambient: material.ambient,
    diffuse: material.diffuse,
    specular: material.specular,
    emissive: material.emissive,
    shininess: material.shininess,
    opacity: material.opacity,
    textures,
  };
}

export function synthesizedObjWorkerMaterial(name: string): StudioBg3dObjWorkerMaterial {
  return {
    name,
    sourceMtlPath: null,
    synthesized: true,
    ambient: [0, 0, 0],
    diffuse: [1, 1, 1],
    specular: [DEFAULT_SPECULAR, DEFAULT_SPECULAR, DEFAULT_SPECULAR],
    emissive: [0, 0, 0],
    shininess: 30,
    opacity: 1,
    textures: [],
  };
}
