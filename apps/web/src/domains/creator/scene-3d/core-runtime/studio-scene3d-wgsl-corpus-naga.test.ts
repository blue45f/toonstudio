/// <reference types="node" />

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE } from "../../bg3d/studio-bg3d-webgpu-live-ink-compute";
import { WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION } from "../../bg3d/studio-bg3d-webgpu-prefix-sum-compaction";
import {
  GPU_FRUSTUM_CULL_INDIRECT_WGSL,
  INSTANCED_LOOP_BLINN_OBJECT_WGSL,
} from "../../render/webgpu-instanced-bvh/instanced-bvh-wgsl-shaders";
import { STUDIO_PATHTRACE_ENTRY_POINT, STUDIO_PATHTRACE_WGSL } from "../../studio-pathtrace-wgsl";
import { WGSL_VRM_SPARSE_MORPH_AND_SKIN } from "../../vrm/studio-vrm-webgpu-skin-morph-compute";
import { buildBackgroundNprGiWgsl } from "../../wasm64/3d-background-npr-line-gi-bake-solver/background-npr-gi-wgsl";
import { WGSL_HI_Z_FRUSTUM_CULL } from "../../wasm64/procedural-pbr-frustum-culler/webgpu-frustum-hi-z-wgsl";
import { WGSL_3D_GI_SHADOW_RAYTRACE } from "../../wasm64/procedural-pbr-frustum-culler/webgpu-gi-bvh-types-wgsl";
import { buildXpbdClothHairWgsl } from "../../wasm64/xpbd-cloth-hair-wind-pose-baker/xpbd-cloth-wgsl-shader";
import { CROWD_INSTANCING_WGSL } from "../../webgpu-crowd-director/crowd-presets-and-wgsl";
import {
  WGSL_COLOR_GRADING_3DLUT_SHADER,
  WGSL_GTAO_SSAO_DOF_SHADER,
  WGSL_WEBTOON_NPR_OUTLINE_SHADER,
} from "../npr-wasm-pipeline/webgpu-npr-ssao-colorgrading";
import { STUDIO_PBD_CLOTH_DRAPE_WGSL } from "../vector-lineart/studio-pbd-cloth-drape-wgsl";

interface Scene3dWgslCorpusEntry {
  readonly id: string;
  readonly source: string;
  readonly computeEntryPoints: readonly string[];
  readonly expectedBindings: number;
}

const SCENE3D_WGSL_CORPUS: readonly Scene3dWgslCorpusEntry[] = Object.freeze([
  { id: "hi-z-frustum-cull", source: WGSL_HI_Z_FRUSTUM_CULL, computeEntryPoints: ["main"], expectedBindings: 7 },
  { id: "gi-shadow-raytrace", source: WGSL_3D_GI_SHADOW_RAYTRACE, computeEntryPoints: ["main"], expectedBindings: 9 },
  { id: "background-npr-gi", source: buildBackgroundNprGiWgsl().wgsl, computeEntryPoints: ["cs_radiosity_one_bounce"], expectedBindings: 4 },
  { id: "instanced-bvh-frustum-cull", source: GPU_FRUSTUM_CULL_INDIRECT_WGSL, computeEntryPoints: ["reset_indirect_args", "cull_frustum_main"], expectedBindings: 4 },
  { id: "instanced-loop-blinn-render", source: INSTANCED_LOOP_BLINN_OBJECT_WGSL, computeEntryPoints: [], expectedBindings: 2 },
  { id: "bg3d-live-ink-compute", source: WGSL_STUDIO_BG3D_LIVE_INK_COMPUTE, computeEntryPoints: ["cs_studio_bg3d_live_ink_lt"], expectedBindings: 7 },
  { id: "bg3d-prefix-sum-compaction", source: WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION, computeEntryPoints: ["cs_blelloch_block_scan", "cs_compact_visible_indirect"], expectedBindings: 8 },
  { id: "vrm-sparse-morph-skin", source: WGSL_VRM_SPARSE_MORPH_AND_SKIN, computeEntryPoints: ["cs_vrm_sparse_morph_and_skin"], expectedBindings: 8 },
  { id: "npr-webtoon-outline", source: WGSL_WEBTOON_NPR_OUTLINE_SHADER, computeEntryPoints: ["mainWebtoonNprOutline"], expectedBindings: 5 },
  { id: "npr-gtao-ssao-dof", source: WGSL_GTAO_SSAO_DOF_SHADER, computeEntryPoints: ["mainGtaoSsaoDof"], expectedBindings: 5 },
  { id: "npr-color-grading-3dlut", source: WGSL_COLOR_GRADING_3DLUT_SHADER, computeEntryPoints: ["mainColorGrading3dLut"], expectedBindings: 5 },
  {
    id: "pbd-cloth-drape",
    source: STUDIO_PBD_CLOTH_DRAPE_WGSL,
    computeEntryPoints: [
      "pbd_predict_positions",
      "pbd_solve_distance_batch",
      "pbd_solve_bending_batch",
      "pbd_project_colliders_and_integrate",
    ],
    expectedBindings: 7,
  },
  {
    id: "xpbd-cloth-hair-wind",
    source: buildXpbdClothHairWgsl().wgsl,
    computeEntryPoints: [
      "cs_xpbd_predict_wind",
      "cs_xpbd_solve_distance_and_colliders",
      "cs_xpbd_finalize_velocity",
    ],
    expectedBindings: 4,
  },
  { id: "crowd-instancing", source: CROWD_INSTANCING_WGSL, computeEntryPoints: ["reset_crowd_indirect", "cull_and_build_indirect"], expectedBindings: 5 },
  {
    id: "pathtrace-megakernel",
    source: STUDIO_PATHTRACE_WGSL,
    computeEntryPoints: [STUDIO_PATHTRACE_ENTRY_POINT],
    expectedBindings: 10,
  },
]);

/** WGSL 1.0 예약어(Dawn/Tint 및 Naga 파서가 식별자 선언을 거부하는 집합). */
const WGSL_1_0_RESERVED_WORDS = new Set<string>([
  "NULL", "Self", "abstract", "active", "alignas", "alignof", "as", "asm",
  "asm_fragment", "async", "attribute", "auto", "await", "become", "cast",
  "catch", "class", "co_await", "co_return", "co_yield", "coherent",
  "column_major", "common", "compile", "compile_fragment", "concept",
  "const_cast", "consteval", "constexpr", "constinit", "crate", "debugger",
  "decltype", "delete", "demote", "demote_to_helper", "do", "dynamic_cast",
  "enum", "explicit", "export", "extends", "extern", "external", "filter",
  "final", "finally", "friend", "from", "fxgroup", "get", "goto", "groupshared",
  "highp", "impl", "implements", "import", "inline", "instanceof", "interface",
  "layout", "lowp", "macro", "macro_rules", "match", "mediump", "meta", "mod",
  "module", "move", "mut", "mutable", "namespace", "new", "nil", "noexcept",
  "noinline", "nointerpolation", "non_coherent", "noncoherent", "noperspective",
  "null", "nullptr", "of", "operator", "package", "packoffset", "partition",
  "pass", "patch", "pixelfragment", "precise", "precision", "premerge", "priv",
  "protected", "pub", "public", "readonly", "ref", "regardless", "register",
  "reinterpret_cast", "require", "resource", "restrict", "self", "set",
  "shared", "sizeof", "smooth", "snorm", "static", "static_assert",
  "static_cast", "std", "subroutine", "super", "target", "template", "this",
  "thread_local", "throw", "trait", "try", "type", "typedef", "typeid",
  "typename", "typeof", "union", "unless", "unorm", "unsafe", "unsized", "use",
  "using", "varying", "virtual", "volatile", "wgsl", "where", "with",
  "writeonly", "yield",
]);

function stripWgslComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/\/\/[^\n]*/gu, "");
}

function findReservedIdentifiers(source: string): readonly string[] {
  const clean = stripWgslComments(source);
  const hits = new Set<string>();
  const declRe =
    /\b(?:let|var(?:\s*<[^>]+>)?|const|fn|struct)\s+([A-Za-z_][A-Za-z0-9_]*)\b|(?:^|[{,;(\n])\s*(?:@[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s*)*([A-Za-z_][A-Za-z0-9_]*)\s*:/gmu;
  for (let m = declRe.exec(clean); m !== null; m = declRe.exec(clean)) {
    const ident = m[1] ?? m[2] ?? "";
    if (WGSL_1_0_RESERVED_WORDS.has(ident)) hits.add(ident);
  }
  return [...hits].sort();
}

function isDelimiterBalanced(source: string): boolean {
  let brace = 0;
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") brace += 1;
    else if (ch === "}") brace -= 1;
    else if (ch === "(") paren += 1;
    else if (ch === ")") paren -= 1;
    else if (ch === "[") bracket += 1;
    else if (ch === "]") bracket -= 1;
    if (brace < 0 || paren < 0 || bracket < 0) return false;
  }
  return brace === 0 && paren === 0 && bracket === 0;
}

function parseComputeEntryPoints(source: string): ReadonlyArray<{ readonly name: string; readonly invocations: number }> {
  const clean = stripWgslComments(source);
  const results: Array<{ readonly name: string; readonly invocations: number }> = [];
  const computeRe =
    /@compute\s+@workgroup_size\(\s*(\d+)(?:\s*,\s*(\d+))?(?:\s*,\s*(\d+))?\s*\)\s*fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gu;
  for (let m = computeRe.exec(clean); m !== null; m = computeRe.exec(clean)) {
    const x = Number(m[1]);
    const y = m[2] ? Number(m[2]) : 1;
    const z = m[3] ? Number(m[3]) : 1;
    results.push({ name: m[4] ?? "", invocations: x * y * z });
  }
  return results;
}

function parseBindingSlots(source: string): { readonly slots: readonly string[]; readonly duplicates: readonly string[] } {
  const clean = stripWgslComments(source);
  const seen = new Set<string>();
  const slots: string[] = [];
  const duplicates: string[] = [];
  const re = /@group\(\s*(\d+)\s*\)\s*@binding\(\s*(\d+)\s*\)/gu;
  for (let m = re.exec(clean); m !== null; m = re.exec(clean)) {
    const key = `g${m[1]}:b${m[2]}`;
    slots.push(key);
    if (seen.has(key)) duplicates.push(key);
    else seen.add(key);
  }
  return { slots, duplicates };
}

function canExecuteNaga(candidate: string): boolean {
  const probe = spawnSync(candidate, ["--version"], { encoding: "utf8" });
  return !probe.error && probe.status === 0;
}

function resolveNagaBinary(): { readonly path: string | null; readonly explicit: boolean } {
  const explicit = process.env.NAGA_BIN?.trim();
  if (explicit) return { path: canExecuteNaga(explicit) ? explicit : null, explicit: true };
  if (canExecuteNaga("naga")) return { path: "naga", explicit: false };
  const cargoBin = join(homedir(), ".cargo", "bin", process.platform === "win32" ? "naga.exe" : "naga");
  if (existsSync(cargoBin) && canExecuteNaga(cargoBin)) return { path: cargoBin, explicit: false };
  return { path: null, explicit: false };
}

describe("3D WGSL 코퍼스 정적 계약 및 WGSL 1.0 예약어 게이트", () => {
  it("모든 3D WGSL 셰이더에서 WGSL 1.0 예약어 충돌이 없고 괄호 균형을 만족한다", () => {
    expect(SCENE3D_WGSL_CORPUS.length).toBeGreaterThanOrEqual(15);
    expect(WGSL_1_0_RESERVED_WORDS.has("target")).toBe(true);
    for (const entry of SCENE3D_WGSL_CORPUS) {
      expect(isDelimiterBalanced(stripWgslComments(entry.source)), `${entry.id}: 괄호 불균형`).toBe(true);
      expect(findReservedIdentifiers(entry.source), `${entry.id}: WGSL 1.0 예약어 충돌`).toEqual([]);
    }
    expect(WGSL_HI_Z_FRUSTUM_CULL).toContain("let mip_info = hiz_mip_meta[mip];");
    expect(WGSL_HI_Z_FRUSTUM_CULL).not.toMatch(/\blet\s+meta\b/u);
    expect(STUDIO_PATHTRACE_WGSL).toContain("var light_target: vec3<f32> = v0.xyz;");
    expect(STUDIO_PATHTRACE_WGSL).not.toMatch(/\bvar\s+target\b/u);
  });

  it("모든 3D WGSL 셰이더의 @compute 엔트리포인트·@workgroup_size(<=256)·@group/@binding 정합성을 만족한다", () => {
    for (const entry of SCENE3D_WGSL_CORPUS) {
      const computeEntries = parseComputeEntryPoints(entry.source);
      expect(computeEntries.map((item) => item.name), `${entry.id}: @compute 엔트리포인트 불일치`).toEqual(entry.computeEntryPoints);
      for (const item of computeEntries) {
        expect(item.invocations, `${entry.id}:${item.name} invocations`).toBeGreaterThanOrEqual(1);
        expect(item.invocations, `${entry.id}:${item.name} invocations`).toBeLessThanOrEqual(256);
      }
      const bindings = parseBindingSlots(entry.source);
      expect(bindings.duplicates, `${entry.id}: 중복 바인딩`).toEqual([]);
      expect(bindings.slots.length, `${entry.id}: 바인딩 개수 불일치`).toBe(entry.expectedBindings);
    }
  });
});

describe("3D WGSL 코퍼스 네이티브 naga 컴파일·검증 게이트", () => {
  it("naga CLI가 존재할 때 3D WGSL 전수 검증 및 MSL 2.1/SPIR-V/WGSL 로워링을 통과한다", () => {
    const resolved = resolveNagaBinary();
    if (resolved.explicit) expect(resolved.path, `NAGA_BIN(${process.env.NAGA_BIN ?? ""}) 실행 불가`).not.toBeNull();
    if (!resolved.path) {
      expect(resolved.path).toBeNull();
      return;
    }

    const tempDir = mkdtempSync(join(tmpdir(), "toonstudio-scene3d-naga-"));
    try {
      const wgslPaths = SCENE3D_WGSL_CORPUS.map((entry) => {
        const wgslPath = join(tempDir, `${entry.id}.wgsl`);
        writeFileSync(wgslPath, entry.source, "utf8");
        return wgslPath;
      });

      const bulk = spawnSync(resolved.path, ["--bulk-validate", ...wgslPaths], { encoding: "utf8" });
      expect(bulk.status, `naga --bulk-validate 실패:\n${bulk.stderr}\n${bulk.stdout}`).toBe(0);

      for (const entry of SCENE3D_WGSL_CORPUS) {
        const wgslPath = join(tempDir, `${entry.id}.wgsl`);
        const metalPath = join(tempDir, `${entry.id}.metal`);
        const spvPath = join(tempDir, `${entry.id}.spv`);
        const outWgslPath = join(tempDir, `${entry.id}.out.wgsl`);
        const lowered = spawnSync(
          resolved.path,
          ["--metal-version", "2.1", wgslPath, metalPath, spvPath, outWgslPath],
          { encoding: "utf8" },
        );
        expect(lowered.status, `naga 로워링 실패(${entry.id}):\n${lowered.stderr}\n${lowered.stdout}`).toBe(0);
        expect(statSync(metalPath).size, `${entry.id}.metal empty`).toBeGreaterThan(0);
        expect(statSync(spvPath).size, `${entry.id}.spv empty`).toBeGreaterThan(0);
        expect(statSync(outWgslPath).size, `${entry.id}.out.wgsl empty`).toBeGreaterThan(0);
      }

      const invalidPath = join(tempDir, "reserved-meta-negative.wgsl");
      writeFileSync(invalidPath, "@compute @workgroup_size(1) fn main() { let meta = 1u; }\n", "utf8");
      const negative = spawnSync(resolved.path, [invalidPath], { encoding: "utf8" });
      expect(negative.status).not.toBe(0);
      expect(`${negative.stderr}\n${negative.stdout}`).toMatch(/reserved keyword/iu);

      const invalidTargetPath = join(tempDir, "reserved-target-negative.wgsl");
      writeFileSync(invalidTargetPath, "@compute @workgroup_size(1) fn main() { var target: u32 = 1u; }\n", "utf8");
      const negativeTarget = spawnSync(resolved.path, [invalidTargetPath], { encoding: "utf8" });
      expect(negativeTarget.status).not.toBe(0);
      expect(`${negativeTarget.stderr}\n${negativeTarget.stdout}`).toMatch(/reserved keyword/iu);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
