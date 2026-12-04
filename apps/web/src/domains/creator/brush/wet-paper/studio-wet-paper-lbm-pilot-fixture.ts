// 제품 진입점에서는 불러오지 않는 합성 흐름층·안료 검증 픽스처.
import { createWetPaperKernel } from "./studio-wet-paper-kernel";
import { StudioWetPaperLbmWebGpuRuntime } from "./studio-wet-paper-lbm-webgpu-runtime";
import { packStudioWetPaperLbmFields } from "./studio-wet-paper-lbm-wgsl";
import { wetPaperLbmEquilibrium, WET_PAPER_LBM_Q } from "./studio-wet-paper-lbm";
import { stepWetPaperPigment } from "./studio-wet-paper-pigment";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";
import { createWetPaperState, prepareWetPaperStep, swapWetPaperBuffers, WET_PAPER_TILE } from "./studio-wet-paper-state";
import { stepWetPaperWater } from "./studio-wet-paper-water";

function fixture() {
  const width = 5 * WET_PAPER_TILE;
  const height = width;
  const cells = width * height;
  const state = createWetPaperState({
    width, height, cells, tilesX: 5, tilesY: 5, originXPx: 0, originYPx: 0, cellPx: 4,
  });
  state.tileWet.fill(1);
  const equilibrium = new Float32Array(WET_PAPER_LBM_Q);
  for (let y = 6; y <= 12; y += 1) {
    for (let x = 6; x <= 12; x += 1) {
      const index = y * width + x;
      const rho = 0.36 - 0.018 * (x - 6);
      wetPaperLbmEquilibrium(rho, 0.025, -0.014, equilibrium);
      state.rhoCur[index] = rho;
      for (let q = 0; q < WET_PAPER_LBM_Q; q += 1) state.fCur[q * cells + index] = equilibrium[q] ?? 0;
      if (x < 9) state.gCur[index] = 0.04;
    }
  }
  // 균질 종이 + 흐름층 전용: 증발·흡수·모세관 이동은 이 실험의 범위가 아니다.
  state.absorb.fill(0);
  state.kappa.fill(0.33);
  return state;
}

function maxError(actual: ArrayLike<number>, expected: ArrayLike<number>): number {
  if (actual.length !== expected.length) throw new Error("검증 출력 평면의 길이가 일치하지 않습니다.");
  let max = 0;
  for (let i = 0; i < actual.length; i += 1) {
    const error = Math.abs((actual[i] as number) - (expected[i] as number));
    if (!Number.isFinite(error)) throw new Error("검증 출력에 유한하지 않은 값이 있습니다.");
    max = Math.max(max, error);
  }
  return max;
}

export async function runWetPaperLbmPilotFixture() {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error("브라우저에서 WebGPU 어댑터를 사용할 수 없습니다.");
  const device = await adapter.requestDevice();
  const cpu = fixture();
  const hybrid = fixture();
  const { grid } = cpu;
  const kernel = createWetPaperKernel({
    ...STUDIO_WET_PAPER_BAKE_PROGRAMS["moxi-sumi-dispersion"], evaporation: 0, seepRate: 0,
  });
  const runtime = new StudioWetPaperLbmWebGpuRuntime(device, { width: grid.width, height: grid.height, kernel });
  const errors = { distributions: 0, density: 0, velocity: 0, pigment: 0 };
  let maxPigmentChange = 0;
  let maxDensityChange = 0;
  const steps = 3;
  try {
    if (await runtime.prepare() !== "ready") throw new Error("흐름층 구동 파이프라인을 준비할 수 없습니다.");
    for (let step = 0; step < steps; step += 1) {
      prepareWetPaperStep(cpu, () => undefined);
      prepareWetPaperStep(hybrid, () => undefined);
      const gpu = await runtime.dispatchPilot({
        fIn: hybrid.fCur,
        rhoIn: hybrid.rhoCur,
        wall: Uint32Array.from(hybrid.wall),
        fields: packStudioWetPaperLbmFields(grid.cells, {
          kappa: hybrid.kappa,
          surface: hybrid.wsCur,
          capillary: hybrid.sCur,
          invCapacity: hybrid.invCapacity,
          paperHeight: hybrid.height,
        }),
      });
      stepWetPaperWater(cpu, kernel, 1);
      stepWetPaperPigment(cpu, kernel);
      hybrid.fNext.set(gpu.fOut);
      hybrid.rhoNext.set(gpu.rhoOut);
      hybrid.wetNext.set(gpu.rhoOut);
      for (let i = 0; i < grid.cells; i += 1) {
        hybrid.ux[i] = gpu.velocity[2 * i] ?? 0;
        hybrid.uy[i] = gpu.velocity[2 * i + 1] ?? 0;
      }
      stepWetPaperPigment(hybrid, kernel);

      errors.distributions = Math.max(errors.distributions, maxError(hybrid.fNext, cpu.fNext));
      errors.density = Math.max(errors.density, maxError(hybrid.rhoNext, cpu.rhoNext));
      errors.velocity = Math.max(errors.velocity, maxError(hybrid.ux, cpu.ux), maxError(hybrid.uy, cpu.uy));
      errors.pigment = Math.max(errors.pigment,
        maxError(hybrid.gNext, cpu.gNext), maxError(hybrid.dep, cpu.dep), maxError(hybrid.fix, cpu.fix));
      maxPigmentChange = Math.max(maxPigmentChange, maxError(cpu.gCur, cpu.gNext));
      maxDensityChange = Math.max(maxDensityChange, maxError(cpu.rhoCur, cpu.rhoNext));
      swapWetPaperBuffers(cpu);
      swapWetPaperBuffers(hybrid);
      cpu.stepIndex += 1;
      hybrid.stepIndex += 1;
    }
    return { steps, cells: grid.cells, errors, maxPigmentChange, maxDensityChange, adapter: adapter.info.description };
  } finally {
    runtime.dispose();
    device.destroy();
  }
}
