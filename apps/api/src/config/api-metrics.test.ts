import { describe, expect, it } from "vitest";

import { apiMetricsOptions } from "./api-metrics";

const env = { NODE_ENV: "production", APITALLY_WRITE_TOKEN: "apt_" + "x".repeat(24) };

describe("API 집계 설정", () => {
  it("운영과 시험 지표를 분리하고 로그와 추적을 차단한다", () => {
    const options = apiMetricsOptions({ ...env, RELEASE_SHA: "a".repeat(40) }, "full");
    expect(options).toMatchObject({
      env: "prod", appVersion: "a".repeat(40), sampleRate: 0, captureLogs: false,
      captureRequestHeaders: false, captureResponseHeaders: false,
      captureRequestBody: false, captureResponseBody: false,
    });
    expect(apiMetricsOptions({ ...env, NODE_ENV: "development" }, "full")?.env).toBe("trial-test");
  });

  it("토큰 누락, 보조 서버, 비활성화 시 초기화하지 않는다", () => {
    expect(apiMetricsOptions({}, "full")).toBeNull();
    for (const role of ["capability-worker", "studio-live"] as const) {
      expect(apiMetricsOptions(env, role)).toBeNull();
    }
    for (const setting of [{ APITALLY_DISABLED: "true" }, { OTEL_SDK_DISABLED: "1" }, { NODE_ENV: "test" }]) {
      expect(apiMetricsOptions({ ...env, ...setting }, "full")).toBeNull();
    }
  });

  it("형식이 잘못된 키나 임의 수집 주소는 값 노출 없이 거부한다", () => {
    for (const setting of [{ APITALLY_WRITE_TOKEN: "invalid" }, { APITALLY_OTLP_ENDPOINT: "http://localhost" }]) {
      expect(() => apiMetricsOptions({ ...env, ...setting }, "full"))
        .toThrow(/^API 측정 설정을 사용할 수 없습니다\.$/);
    }
  });
});
