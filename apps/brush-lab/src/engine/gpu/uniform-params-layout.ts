export type ParamScalarType = "u32" | "f32";

/**
 * 유화 dab 레코드(동적 uniform). 같은 dispatch 묶음 안에서 dab마다 값이 달라야 하는데 `queue.writeBuffer`는 제출 앞에서
 * 한꺼번에 실행되므로, 레코드를 256 B 간격(`minUniformBufferOffsetAlignment`)으로 모두 올리고 dispatch마다 동적 오프셋으로 고른다.
 * dab 1개당 레코드 2개(`src_buf` 0/1)를 쓴다: 밀기 패스 j는 레코드 j % 2(읽기 벌 = j % 2, 쓰기 벌 = 1 − j % 2)를, 나머지 커널은 레코드 0을 쓴다.
 * 멤버 순서 = 바이트 순서(전부 4 B 스칼라). `layout.test.ts`가 WGSL struct와 대조한다.
 */
export const OIL_DAB_MEMBERS = [
  ["dab_index", "u32"],
  /** 창(window) = dab 영향 범위(AABB)를 밀기 여유(passes칸)만큼 넓혀 캔버스로 자른 픽셀 사각형(inclusive). */
  ["win_x0", "i32"],
  ["win_y0", "i32"],
  ["win_x1", "i32"],
  ["win_y1", "i32"],
  /** dab 셰이드 범위 = AABB를 캔버스로 자른 사각형(inclusive, 창 안쪽). */
  ["in_x0", "i32"],
  ["in_y0", "i32"],
  ["in_x1", "i32"],
  ["in_y1", "i32"],
  /** 창 셀 수(= 창 너비 × 높이). */
  ["cell_count", "u32"],
  /** 이번 밀기 패스가 읽는 스크래치 벌(0/1). 쓰는 벌은 1 − src_buf. */
  ["src_buf", "u32"],
  /** 밀기 패스가 모두 끝난 뒤 최신 상태가 있는 벌(밀기 없으면 0, 있으면 패스 수 % 2). */
  ["cur_buf", "u32"],
  /** `Math.cos/sin(dab.angle)`(호스트 f64 값을 f32로). */
  ["cos_a", "f32"],
  ["sin_a", "f32"],
] as const satisfies readonly (readonly [string, ParamScalarType | "i32"])[];
export const OIL_RECORD_BYTES = 256;
/** 프레임(청크) 하나가 담을 수 있는 유화 dab 수. 초과는 StrokeBudgetExceededError(fail-visible). */
export const MAX_OIL_DABS_PER_FRAME = 4096;
/** dab당 레코드 수(밀기 핑퐁 읽기 벌 0/1). */
export const OIL_RECORDS_PER_DAB = 2;
export const OIL_RECORDS_BYTES = OIL_RECORD_BYTES * OIL_RECORDS_PER_DAB * MAX_OIL_DABS_PER_FRAME;
export const OIL_WORKGROUP = 256;

/**
 * 수채 물 스텝 서브스텝 상수 + 종이·섬유 + 유화 상수의 uniform 블록(`wet_kernel`). 모두 4 B 스칼라, 순서 = 바이트 순서.
 * 앞 33개는 `wet/step-water.ts` `makeWaterKernel`(`WaterKernel`)의 필드(같은 순서)이고 호스트가 같은 함수로 계산해 올린다
 * (`cure_limit`은 정수값을 f32로). 이어서 종이 샘플링·섬유 차단 상수, 유화 상수가 온다.
 * `layout.test.ts`가 `WaterKernel` 키 순서와 대조한다.
 */
export const WET_KERNEL_MEMBERS = [
  ["surf_tension", "f32"],
  ["alpha", "f32"],
  ["beta", "f32"],
  ["cap_scale", "f32"],
  ["dc", "f32"],
  ["theta_c", "f32"],
  ["kc", "f32"],
  ["es", "f32"],
  ["ef", "f32"],
  ["ec", "f32"],
  ["dry_tail", "f32"],
  ["edge_boost", "f32"],
  ["eta_edge", "f32"],
  ["kh_flow", "f32"],
  ["g_ax", "f32"],
  ["g_ay", "f32"],
  ["dp", "f32"],
  ["inv_gref", "f32"],
  ["grain_drift", "f32"],
  ["edge_drift", "f32"],
  ["lambda_k", "f32"],
  ["rho_k", "f32"],
  ["omega_k", "f32"],
  ["pin", "f32"],
  ["gran", "f32"],
  ["glue_gain", "f32"],
  ["dry_brush", "f32"],
  ["rewet", "f32"],
  ["cure_limit", "f32"],
  ["s_wake", "f32"],
  ["hf", "f32"],
  ["omega_lbm", "f32"],
  ["tau", "f32"],
  /** `fiberLinkBlocking(fiberBlocking, fiberAnisotropy)`의 섬유 방향·가로 방향 κ. */
  ["fiber_par", "f32"],
  ["fiber_perp", "f32"],
  /** 종이 없음 κ 기준 k0 = `fiberBlocking`. */
  ["fiber_k0", "f32"],
  ["fiber_rough", "f32"],
  /** 섬유 줄무늬 노이즈 시드(`DEFAULT_PAPER_SPEC.seed`). */
  ["fiber_seed", "u32"],
  /** 종이 샘플(`samplePaper`) 스펙: scale·cos/sin(rotation)(호스트 Math.cos/sin)·rotation·nearest 여부. */
  ["paper_scale_w", "f32"],
  ["paper_cos", "f32"],
  ["paper_sin", "f32"],
  ["paper_rot", "f32"],
  ["paper_nearest", "u32"],
  /** 유화: 밀기 비율 oilDepth·(1 − viscosity), 패스 수, 혼색 깊이, 붓 픽업. */
  ["oil_push", "f32"],
  ["oil_passes", "u32"],
  ["oil_mixing", "f32"],
  ["oil_pickup", "f32"],
  /** 유화 레벨링 유량 계수 rate = OIL_LEVEL_RATE·(1 − viscosity)·(hMs/(1000/60))·Bingham 항복 높이·건조 감쇠 계수. */
  ["oil_rate", "f32"],
  ["oil_yield_h", "f32"],
  ["oil_decay", "f32"],
] as const satisfies readonly (readonly [string, ParamScalarType])[];

export type WetKernelMemberName = (typeof WET_KERNEL_MEMBERS)[number][0];
/** `wet_kernel` uniform 크기(16 B 정렬). */
export const WET_KERNEL_BYTES = Math.ceil((WET_KERNEL_MEMBERS.length * 4) / 16) * 16;
export type WetKernelValues = Record<WetKernelMemberName, number>;

/** `wet_kernel` 값을 ArrayBuffer로 인코딩한다(u32는 정수, f32는 fround). */
export function encodeWetKernel(values: WetKernelValues): ArrayBuffer {
  const buffer = new ArrayBuffer(WET_KERNEL_BYTES);
  const view = new DataView(buffer);
  WET_KERNEL_MEMBERS.forEach(([name, type], i) => {
    const v = values[name];
    if (type === "u32") view.setUint32(i * 4, Math.max(0, Math.floor(v)) >>> 0, true);
    else view.setFloat32(i * 4, v, true);
  });
  return buffer;
}

/**
 * Params 유니폼 필드(순서 = 바이트 순서). 스칼라 뒤에 `edge_curve: array<vec4<f32>, 16>`(64샘플)가 온다.
 * WGSL struct는 `common.wgsl.ts`가 이 표에서 생성한다.
 */
export const PARAMS_SCALARS = [
  ["dab_count", "u32"],
  ["tiles_x", "u32"],
  ["tiles_y", "u32"],
  ["tile_count", "u32"],
  ["width", "u32"],
  ["height", "u32"],
  ["stroke_capacity", "u32"],
  ["wet_capacity", "u32"],
  ["blend_mode", "u32"],
  ["seed", "u32"],
  ["frame_index", "u32"],
  ["paper_enabled", "u32"],
  ["tip_atlas_tile", "u32"],
  ["tip_levels", "u32"],
  ["wet_enabled", "u32"],
  ["km_mixing", "u32"],
  ["filter_mode", "u32"],
  ["impasto_enabled", "u32"],
  ["edge_curve_len", "u32"],
  ["edge_curve_enabled", "u32"],
  /** 표면에 임파스토 높이가 한 번이라도 쌓였는가(CPU Surface.hasHeight 미러) — 표시 시점 릴리프 조명 게이트. */
  ["has_height", "u32"],
  /** 문서에 아직 굽지 않은 수채 층(안료)이 있는가(CPU Surface.waterLayer 미러) — 표시 시점 수채 합성 게이트. */
  ["wet_water_layer", "u32"],
  /** 문서에 아직 굽지 않은 유화 층이 있는가(CPU Surface.oilLayer 미러) — 표시 시점 유화 합성 게이트. */
  ["wet_oil_layer", "u32"],
  /** 마지막 습식 획의 KM 혼색 여부(`wet.render.km` 미러). 표시 합성이 바탕과 KM 혼색을 할지 정한다. */
  ["wet_render_km", "u32"],
  /** 1이면 획 정착 루프다(`wet_settle_done`이 서 있으면 유화 건조 등 물 스텝 이후 단계를 건너뛴다). */
  ["wet_settle", "u32"],
  ["stroke_opacity", "f32"],
  ["paper_scale", "f32"],
  ["paper_rotation", "f32"],
  ["paper_size", "f32"],
  /** smudge 운반 색의 dab당 픽업 비율(`smudgePickupPerDab(spacing)`). smudge가 아니면 0. */
  ["smudge_pickup", "f32"],
  ["light_x", "f32"],
  ["light_y", "f32"],
  ["light_z", "f32"],
  ["impasto_gain", "f32"],
] as const satisfies readonly (readonly [string, ParamScalarType])[];

export type ParamScalarName = (typeof PARAMS_SCALARS)[number][0];

/** edge_curve LUT 샘플 수(= 16 × vec4). 이 길이까지의 곡선은 `evalCurve`와 동일하게 평가된다. */
export const PARAMS_EDGE_CURVE_SAMPLES = 64;
/** 스칼라 영역 바이트(16 정렬). */
export const PARAMS_SCALAR_BYTES = Math.ceil((PARAMS_SCALARS.length * 4) / 16) * 16;
export const PARAMS_EDGE_CURVE_OFFSET = PARAMS_SCALAR_BYTES;
/** Params 유니폼 크기(바이트, 16의 배수). */
export const PARAMS_BYTES = PARAMS_SCALAR_BYTES + PARAMS_EDGE_CURVE_SAMPLES * 4;

/** 블렌드 모드 → u32. `raster/composite.ts` BlendMode 순서와 같다. */
export const BLEND_MODE_ID = { normal: 0, multiply: 1, erase: 2, max: 3 } as const;
/** 샘플링 필터 → u32. `texture/sampling.ts` SAMPLING_FILTERS 순서와 같다. */
export const FILTER_MODE_ID = { nearest: 0, bilinear: 1, trilinear: 2, anisotropic: 3 } as const;

export type ParamsValues = Record<ParamScalarName, number> & { edgeCurve: readonly number[] };

/**
 * Params 값을 ArrayBuffer로 인코딩한다(u32는 정수로 절삭, f32는 fround).
 * edge_curve는 곡선을 그대로 복사한다(최대 64점, 초과 시 64점으로 선형 재표본).
 */
export function encodeParams(values: ParamsValues): ArrayBuffer {
  const buffer = new ArrayBuffer(PARAMS_BYTES);
  const view = new DataView(buffer);
  PARAMS_SCALARS.forEach(([name, type], i) => {
    const v = values[name];
    if (type === "u32") view.setUint32(i * 4, Math.max(0, Math.floor(v)) >>> 0, true);
    else view.setFloat32(i * 4, v, true);
  });
  const curve = values.edgeCurve;
  const samples = packEdgeCurve(curve);
  for (let i = 0; i < PARAMS_EDGE_CURVE_SAMPLES; i += 1) {
    view.setFloat32(PARAMS_EDGE_CURVE_OFFSET + i * 4, samples[i] ?? 0, true);
  }
  return buffer;
}

/** 곡선 → LUT 64샘플. 길이 ≤ 64면 그대로(남은 칸 0), 초과면 64점 선형 재표본. */
export function packEdgeCurve(curve: readonly number[]): Float32Array {
  const out = new Float32Array(PARAMS_EDGE_CURVE_SAMPLES);
  if (curve.length <= PARAMS_EDGE_CURVE_SAMPLES) {
    for (let i = 0; i < curve.length; i += 1) out[i] = curve[i] ?? 0;
    return out;
  }
  for (let i = 0; i < PARAMS_EDGE_CURVE_SAMPLES; i += 1) {
    out[i] = sampleCurveLinear(curve, i / (PARAMS_EDGE_CURVE_SAMPLES - 1));
  }
  return out;
}

/** WGSL `edge_curve_len`에 넣을 유효 길이. */
export function edgeCurveLength(curve: readonly number[]): number {
  return Math.min(curve.length, PARAMS_EDGE_CURVE_SAMPLES);
}

/** 항등 곡선 여부(`raster/fine-raster.ts`의 isIdentityCurve 미러). 항등이면 GPU도 LUT를 건너뛴다. */
export function isIdentityEdgeCurve(curve: readonly number[]): boolean {
  if (curve.length === 2) return curve[0] === 0 && curve[1] === 1;
  for (let i = 0; i < curve.length; i += 1) {
    if (Math.abs((curve[i] ?? 0) - i / (curve.length - 1)) > 1e-9) return false;
  }
  return true;
}

/** `core/curve.ts` evalCurve와 같은 규약(상대 import 대신 로컬 미러, 테스트가 대조). */
export function sampleCurveLinear(curve: readonly number[], t: number): number {
  const n = curve.length;
  if (n === 0) return 0;
  if (n === 1) return curve[0] ?? 0;
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  const scaled = clamped * (n - 1);
  const lower = Math.floor(scaled);
  const upper = Math.min(n - 1, lower + 1);
  const frac = scaled - lower;
  const lo = curve[lower] ?? 0;
  const hi = curve[upper] ?? lo;
  return lo + (hi - lo) * frac;
}

/**
 * 인스턴싱(비교 레인) 유니폼 필드. `samplingHelpersWgsl("inst_params")`가 요구하는 필드를 포함하고
 * 뒤에 `edge_curve: array<vec4<f32>, 16>`가 온다.
 */
export const INST_PARAMS_SCALARS = [
  ["width", "u32"],
  ["height", "u32"],
  ["blend_mode", "u32"],
  ["filter_mode", "u32"],
  ["tip_atlas_tile", "u32"],
  ["tip_levels", "u32"],
  ["paper_enabled", "u32"],
  ["edge_curve_len", "u32"],
  ["edge_curve_enabled", "u32"],
  ["stroke_pass", "u32"],
  ["stroke_opacity", "f32"],
  ["paper_scale", "f32"],
  ["paper_rotation", "f32"],
  ["paper_size", "f32"],
  ["pad_a", "u32"],
  ["pad_b", "u32"],
] as const satisfies readonly (readonly [string, ParamScalarType])[];

export type InstParamScalarName = (typeof INST_PARAMS_SCALARS)[number][0];
export const INST_PARAMS_SCALAR_BYTES = Math.ceil((INST_PARAMS_SCALARS.length * 4) / 16) * 16;
export const INST_PARAMS_BYTES = INST_PARAMS_SCALAR_BYTES + PARAMS_EDGE_CURVE_SAMPLES * 4;

export type InstParamsValues = Record<InstParamScalarName, number> & { edgeCurve: readonly number[] };

/** 인스턴싱 유니폼 인코딩(encodeParams와 같은 규약). */
export function encodeInstParams(values: InstParamsValues): ArrayBuffer {
  const buffer = new ArrayBuffer(INST_PARAMS_BYTES);
  const view = new DataView(buffer);
  INST_PARAMS_SCALARS.forEach(([name, type], i) => {
    const v = values[name];
    if (type === "u32") view.setUint32(i * 4, Math.max(0, Math.floor(v)) >>> 0, true);
    else view.setFloat32(i * 4, v, true);
  });
  const samples = packEdgeCurve(values.edgeCurve);
  for (let i = 0; i < PARAMS_EDGE_CURVE_SAMPLES; i += 1) {
    view.setFloat32(INST_PARAMS_SCALAR_BYTES + i * 4, samples[i] ?? 0, true);
  }
  return buffer;
}
