import type { INestApplication } from "@nestjs/common";
import type { ApitallyOptions } from "apitally/nestjs";
import type { ApiRuntimeRole } from "./runtime-role";

/** 키가 없는 실행과 보조 워커는 OpenTelemetry 전역 상태를 설치하지 않는다. */
export function apiMetricsOptions(
  env: NodeJS.ProcessEnv,
  role: ApiRuntimeRole,
): ApitallyOptions | null {
  const token = env.APITALLY_WRITE_TOKEN?.trim();
  if (role !== "full" || !token || env.NODE_ENV === "test"
    || [env.APITALLY_DISABLED, env.OTEL_SDK_DISABLED].some(
      flag => /^(1|true|yes)$/i.test(flag?.trim() ?? ""),
    )) return null;
  // SDK의 잘못된 키 진단은 일부 문자를 출력한다. 초기화 전에 차단한다.
  if (!/^apt_[A-Za-z0-9]{24}$/.test(token) || env.APITALLY_OTLP_ENDPOINT?.trim()) {
    throw new Error("API 측정 설정을 사용할 수 없습니다.");
  }
  const sha = env.RELEASE_SHA?.trim();
  return {
    writeToken: token,
    env: env.NODE_ENV === "production" ? "prod" : "trial-test",
    appVersion: sha && /^[a-f0-9]{40}$/.test(sha) ? sha : undefined,
    sampleRate: 0,
    captureLogs: false,
    captureRequestHeaders: false,
    captureResponseHeaders: false,
    captureRequestBody: false,
    captureResponseBody: false,
  };
}

export async function configureApiMetrics(app: INestApplication, role: ApiRuntimeRole) {
  try {
    const options = apiMetricsOptions(process.env, role);
    if (!options) return;
    // NestJS 미들웨어 등록 함수라 React 훅 규칙 오탐을 피하려 별칭으로 호출한다.
    const { useApitally: registerApitally } = await import("apitally/nestjs");
    registerApitally(app, options);
    console.info(JSON.stringify({ event: "api_metrics_configured", env: options.env }));
  } catch {
    console.warn("API 측정을 시작하지 못했습니다. SDK 설치와 수집 설정을 확인하세요.");
  }
}
