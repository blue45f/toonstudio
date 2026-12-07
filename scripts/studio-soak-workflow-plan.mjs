import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const STUDIO_SOAK_PROFILES = Object.freeze([
  { id: "desktop", profile: "desktop", webgpu: "0" },
  { id: "desktop-webgpu", profile: "desktop", webgpu: "1" },
  { id: "kakaotalk-android", profile: "kakaotalk-android-360", webgpu: "0" },
  { id: "instagram-ios", profile: "instagram-ios-390", webgpu: "0" },
  { id: "naver-android", profile: "naver-android-412", webgpu: "0" },
]);

function choice(name, value, allowed, fallback) {
  const selected = value?.trim() || fallback;
  if (!allowed.includes(selected)) throw new Error(`${name}: ${allowed.join(", ")} 중 하나를 선택하세요.`);
  return selected;
}

function integer(name, value, fallback, maximum) {
  const parsed = Number(value?.trim() || fallback);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${name}: 1부터 ${maximum}까지의 정수를 입력하세요.`);
  }
  return String(parsed);
}

function flag(name, value, fallback) {
  const selected = choice(name, value, ["true", "false", "1", "0"], fallback ? "1" : "0");
  return selected === "true" || selected === "1" ? "1" : "0";
}

/** 수동 입력을 실행 전에 검증하고, 정기 검사의 기존 다섯 환경은 유지한다. */
export function createStudioSoakWorkflowPlan(env = process.env) {
  const manual = env.GITHUB_EVENT_NAME === "workflow_dispatch";
  const requested = manual ? env : {};
  const profile = choice("profile", requested.SOAK_PROFILE,
    ["all", ...STUDIO_SOAK_PROFILES.map((entry) => entry.id)], "all");
  const selected = STUDIO_SOAK_PROFILES.filter((entry) => profile === "all" || entry.id === profile);
  const baseline = flag("latency_baseline", requested.SOAK_LATENCY_BASELINE, false);
  const diagnostic = flag("diagnostic", requested.SOAK_DIAGNOSTIC, false);
  const minutes = integer("minutes", requested.SOAK_MINUTES, 300, 300);
  const workload = choice("workload", requested.SOAK_WORKLOAD, ["bounded-churn", "accumulate"], "bounded-churn");
  const measurePointerLatency = flag("measure_pointer_latency", requested.SOAK_MEASURE_POINTER_LATENCY, !manual);
  const verifyPersistence = flag("verify_persistence", requested.SOAK_VERIFY_PERSISTENCE, diagnostic === "0");
  const checkLatencyRegression = flag("check_latency_regression", requested.SOAK_CHECK_LATENCY_REGRESSION, !manual);
  if (baseline === "1" && profile !== "desktop") {
    throw new Error("대표 지연 검사는 desktop의 Playwright mouse 환경만 지원합니다. profile=desktop으로 별도 실행하세요.");
  }
  if (diagnostic === "1" && Number(minutes) > 3) {
    throw new Error("CPU·GPU 진단은 minutes를 1~3분으로 지정하세요. 장시간 수락 검사는 diagnostic을 끄세요.");
  }
  if (diagnostic === "1" && baseline === "1") {
    throw new Error("대표 지연 수락 검사와 CPU·GPU 진단은 별도로 실행하세요.");
  }
  if (diagnostic === "1" && (verifyPersistence === "1" || checkLatencyRegression === "1")) {
    throw new Error("CPU·GPU 진단은 verify_persistence=false와 check_latency_regression=false로 실행하세요. 저장·지연 수락 검사는 diagnostic=false로 분리하세요.");
  }
  if (checkLatencyRegression === "1" && workload !== "bounded-churn") {
    throw new Error("지연 회귀 비교는 workload=bounded-churn에서 실행하세요. accumulate 원고의 증가를 같은 부하의 시간 경과로 해석하지 않습니다.");
  }
  if (checkLatencyRegression === "1" && measurePointerLatency !== "1") {
    throw new Error("지연 회귀 비교에는 measure_pointer_latency=true가 필요합니다.");
  }
  return {
    matrix: JSON.stringify({ include: selected }),
    minutes,
    workload,
    input: choice("input", requested.SOAK_INPUT, ["auto", "mouse", "pen", "touch"], "auto"),
    brush_cycles: integer("brush_cycles", requested.SOAK_BRUSH_CYCLES, 5, 100),
    sample_heap_per_stroke: flag("sample_heap_per_stroke", requested.SOAK_SAMPLE_HEAP_PER_STROKE, false),
    stop_on_failure: flag("stop_on_failure", requested.SOAK_STOP_ON_FAILURE, manual),
    measure_pointer_latency: measurePointerLatency,
    verify_persistence: verifyPersistence,
    check_latency_regression: checkLatencyRegression,
    latency_profile: baseline === "1" ? selected[0].id : "none",
    diagnostic,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const plan = createStudioSoakWorkflowPlan();
    if (!process.env.GITHUB_OUTPUT) throw new Error("검증 계획을 전달할 GITHUB_OUTPUT 경로가 없습니다.");
    appendFileSync(process.env.GITHUB_OUTPUT,
      Object.entries(plan).map(([key, value]) => `${key}=${value}\n`).join(""));
    console.log(`Studio 소크 계획: ${plan.minutes}분 · ${plan.workload} · ${plan.input} · ${plan.matrix}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
