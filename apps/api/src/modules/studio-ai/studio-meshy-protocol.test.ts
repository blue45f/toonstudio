import { describe, expect, it } from "vitest";

import type { Studio3dGenerationJobIdentity } from "./studio-3d-generation-provider";
import {
  MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  MESHY_3D_PROVIDER_ID,
  MESHY_TASKS_ENDPOINT,
  buildMeshyPostProcessRequest,
  extractMeshyTaskEndpoint,
  isMeshy3dCreditsExhaustedError,
  mapMeshyFailure,
  mapMeshyTaskFailure,
  parseMeshyRetryAfterMs,
  resolveMeshyGeometryOptions,
} from "./studio-meshy-protocol";

function taskAt(subscriptionKey: string, taskUuid = "existing-task-1"): Studio3dGenerationJobIdentity {
  return {
    providerId: MESHY_3D_PROVIDER_ID,
    requestId: "request-1",
    taskUuid,
    subscriptionKey,
    jobUuids: [taskUuid],
  };
}

describe("Meshy 작업 경로 호환", () => {
  it.each([
    "/openapi/v2/tasks",
    "/openapi/v2/text-to-3d",
    "/openapi/v2/image-to-3d",
    "/openapi/v2/multi-image-to-3d",
    "/openapi/v2/retexture",
    "/openapi/v2/remesh",
    "/openapi/v2/rigging",
    "/openapi/v2/animations",
    "/openapi/v2/uv-unwrap",
    "/openapi/v2/print/analyze",
    "/openapi/v2/print/multi-color",
    "/openapi/v1/image-to-3d",
    "/openapi/v1/multi-image-to-3d",
    "/openapi/v1/retexture",
    "/openapi/v1/remesh",
    "/openapi/v1/rigging",
    "/openapi/v1/animation",
    "/openapi/v1/animations",
    "/openapi/v1/uv-unwrap",
    "/openapi/v1/printability",
    "/openapi/v1/multicolor-3mf",
    "/openapi/v1/print/analyze",
    "/openapi/v1/print/multi-color",
  ])("저장된 %s 작업을 공통 Tasks 경로로 조회한다", (subscriptionKey) => {
    expect(extractMeshyTaskEndpoint(taskAt(subscriptionKey))).toBe("/openapi/v2/tasks");
    expect(MESHY_TASKS_ENDPOINT).toBe("/openapi/v2/tasks");
  });

  it("Creative Lab 작업은 기존 v1 경로를 유지한다", () => {
    expect(extractMeshyTaskEndpoint(taskAt("/openapi/v1/creative-lab"))).toBe("/openapi/v1/creative-lab");
  });

  it.each([
    "/openapi/v2/tasks/other-task",
    "/openapi/v2/tasks?type=rig",
    "/openapi/v2/creative-lab",
    "https://other.example/tasks",
  ])("허용되지 않은 작업 경로 %s를 거절한다", (subscriptionKey) => {
    expect(() => extractMeshyTaskEndpoint(taskAt(subscriptionKey))).toThrow(/allowlisted/);
  });

  it.each(["", ".", "..", "../other", "task?x=1", "a".repeat(129)])("유효하지 않은 작업 ID %s를 거절한다", (taskId) => {
    expect(() => extractMeshyTaskEndpoint(taskAt(MESHY_TASKS_ENDPOINT, taskId))).toThrow(/taskUuid/);
  });
});

describe("Meshy 후처리 요청", () => {
  it("Remesh에서 지정한 형식을 유지하고 기본 형식은 바꾸지 않는다", () => {
    const defaultRequest = buildMeshyPostProcessRequest({ kind: "remesh", requestId: "remesh", inputTaskId: "model-1" });
    expect(defaultRequest).toEqual({
      endpoint: "/openapi/v2/remesh",
      estimatedCredits: 5,
      body: { input_task_id: "model-1", topology: "quad" },
    });
    const withFormats = buildMeshyPostProcessRequest({
      kind: "remesh", requestId: "remesh", inputTaskId: "model-1", topology: "triangle",
      targetPolycount: 10_000, targetFormats: ["glb", "fbx"],
    });
    expect(withFormats.body).toEqual({
      input_task_id: "model-1", topology: "triangle", target_polycount: 10_000, target_formats: ["glb", "fbx"],
    });
  });

  it("제거된 originAt을 조용히 버리거나 추가 작업으로 바꾸지 않는다", () => {
    expect(() => buildMeshyPostProcessRequest({
      kind: "remesh", requestId: "remesh", inputTaskId: "model-1", originAt: "bottom",
    })).toThrow(/separate Resize task/);
  });

  it("Rigging은 기존 기본 높이와 골격을 명시하고 사용자가 지정한 높이를 유지한다", () => {
    const request = { kind: "rigging", requestId: "rig", inputTaskId: "model-1", faceCount: 30_000 } as const;
    expect(buildMeshyPostProcessRequest(request)).toEqual({
      endpoint: "/openapi/v2/rigging",
      estimatedCredits: 5,
      body: { input_task_id: "model-1", height_meters: 1.7, skeleton_template: "meshyrig" },
    });
    expect(buildMeshyPostProcessRequest({ ...request, heightMeters: 0.8 }).body).toMatchObject({ height_meters: 0.8 });
    expect(() => buildMeshyPostProcessRequest({ ...request, textureImageUrl: "https://assets.example/texture.png" })).toThrow(/embed textures in the GLB/);
  });

  it("Animation의 복수형 경로와 프레임 속도 요청을 보낸다", () => {
    expect(buildMeshyPostProcessRequest({
      kind: "animation", requestId: "animation", rigTaskId: "rig-1", actionId: 0, fps: 24,
    })).toEqual({
      endpoint: "/openapi/v2/animations",
      estimatedCredits: 3,
      body: { rig_task_id: "rig-1", action_id: 0, post_process: { operation_type: "change_fps", fps: 24 } },
    });
  });

  it("UV와 인쇄 후처리를 공식 경로 및 매개변수에 맞춘다", () => {
    expect(buildMeshyPostProcessRequest({
      kind: "uv-unwrap", requestId: "uv", inputTaskId: "model-1", faceCount: 20_000,
    })).toMatchObject({ endpoint: "/openapi/v2/uv-unwrap", body: { input_task_id: "model-1" } });
    expect(buildMeshyPostProcessRequest({
      kind: "printability", requestId: "print", inputTaskId: "model-1", targetHeightMm: 150,
    })).toEqual({
      endpoint: "/openapi/v2/print/analyze",
      estimatedCredits: 0,
      body: { input_task_id: "model-1", intended_print_height_mm: 150 },
    });
    expect(buildMeshyPostProcessRequest({
      kind: "multicolor-3mf", requestId: "colors", inputTaskId: "model-1", maxColors: 8,
    })).toEqual({
      endpoint: "/openapi/v2/print/multi-color", estimatedCredits: 10, body: { input_task_id: "model-1", max_colors: 8 },
    });
  });

  it.each([0.5, 1001, NaN])("인쇄 높이 %s는 요청 전에 거절한다", (targetHeightMm) => {
    expect(() => buildMeshyPostProcessRequest({
      kind: "printability", requestId: "print", inputTaskId: "model-1", targetHeightMm,
    })).toThrow(/1\.\.1000mm/);
  });

  it("Creative Lab 요청은 기존 계약을 유지한다", () => {
    expect(buildMeshyPostProcessRequest({
      kind: "creative-lab", requestId: "merch", merchType: "figure", prompt: "mascot",
    })).toEqual({
      endpoint: "/openapi/v1/creative-lab", estimatedCredits: 36, body: { merch_type: "figure", prompt: "mascot" },
    });
  });

  it("서로 충돌하는 모델 입력을 거절한다", () => {
    expect(() => buildMeshyPostProcessRequest({
      kind: "remesh", requestId: "remesh", inputTaskId: "model-1", modelUrl: "https://assets.example/model.glb",
    })).toThrow(/exactly one/);
  });

  it("너무 긴 원본 작업 ID를 잘라서 다른 작업으로 요청하지 않는다", () => {
    const tooLong = "a".repeat(129);
    expect(() => buildMeshyPostProcessRequest({
      kind: "remesh", requestId: "remesh", inputTaskId: tooLong,
    })).toThrow(/inputTaskId/);
    expect(() => buildMeshyPostProcessRequest({
      kind: "animation", requestId: "animation", rigTaskId: tooLong, actionId: 0,
    })).toThrow(/rigTaskId/);
    expect(buildMeshyPostProcessRequest({
      kind: "remesh", requestId: "remesh", inputTaskId: ` ${"a".repeat(128)} `,
    }).body.input_task_id).toBe("a".repeat(128));
  });

  it("일반 생성과 Remesh도 공식 최소 폴리곤 수 100을 검증한다", () => {
    expect(() => resolveMeshyGeometryOptions({
      aiModel: "latest", modelType: undefined, topology: "triangle", targetFaceCount: 99,
    })).toThrow(/at least 100/);
    expect(() => buildMeshyPostProcessRequest({
      kind: "remesh", requestId: "remesh", inputTaskId: "model-1", targetPolycount: 99,
    })).toThrow(/at least 100/);
    expect(buildMeshyPostProcessRequest({
      kind: "remesh", requestId: "remesh", inputTaskId: "model-1", targetPolycount: 100,
    }).body.target_polycount).toBe(100);
  });

  it("Smart Topology 별칭은 유지하고 제거된 model_type을 보내지 않는다", () => {
    expect(resolveMeshyGeometryOptions({
      aiModel: "latest", modelType: "lowpoly", topology: "triangle", targetFaceCount: 500,
    })).toEqual({ ai_model: "meshy-t2.5", topology: "triangle", target_polycount: 500 });
    expect(resolveMeshyGeometryOptions({
      aiModel: "meshy-7", modelType: undefined, topology: "triangle", targetFaceCount: undefined,
    })).toEqual({ ai_model: "meshy-7.1", topology: "triangle" });
  });
});

describe("Meshy 오류 분류", () => {
  const credential = "fixture-credential-for-redaction";

  it("API 키 오류와 403 권한·검열 오류를 구분한다", () => {
    expect(mapMeshyFailure(401, { message: "Invalid key" }, credential)).toMatchObject({ code: "authentication", retryable: false });
    expect(mapMeshyFailure(404, { code: "api_key_invalid", type: "authentication_error" }, credential)).toMatchObject({ code: "authentication" });
    for (const code of ["moderation_blocked_nsfw", "ip_not_authorized", "access_denied"]) {
      expect(mapMeshyFailure(403, { code, type: code.startsWith("moderation") ? "invalid_input" : "permission_denied" }, credential)).toMatchObject({
        code: "provider-rejected", providerCode: code, retryable: false, responseStatus: 403,
      });
    }
  });

  it("402 요금제 제한을 잔액 소진으로 처리하지 않는다", () => {
    const planError = mapMeshyFailure(402, { code: "plan_upgrade_required", type: "permission_denied", message: "Upgrade required" }, credential);
    expect(planError).toMatchObject({ code: "provider-rejected", providerCode: "plan_upgrade_required", responseStatus: 402 });
    expect(isMeshy3dCreditsExhaustedError(planError)).toBe(false);
    for (const code of ["insufficient_credits", "credit_limit_reached"]) {
      const creditError = mapMeshyFailure(402, { code, type: "insufficient_credits" }, credential);
      expect(creditError.providerCode).toBe(MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE);
      expect(isMeshy3dCreditsExhaustedError(creditError)).toBe(true);
    }
    expect(isMeshy3dCreditsExhaustedError(mapMeshyFailure(402, { code: "PaymentRequired" }, credential))).toBe(true);
  });

  it("새 오류 코드도 type으로 분류하고 메시지 문구로 잔액을 추측하지 않는다", () => {
    expect(mapMeshyFailure(429, { code: "future_queue_limit", type: "rate_limited" }, credential, "12")).toMatchObject({
      code: "rate-limited", providerCode: "future_queue_limit", retryable: true, retryAfterMs: 12_000,
    });
    expect(mapMeshyFailure(422, { code: "future_pose_failure", type: "service_unavailable" }, credential)).toMatchObject({
      code: "provider-unavailable", providerCode: "future_pose_failure", retryable: true,
    });
    expect(mapMeshyFailure(400, { code: "parameter_invalid_value", type: "invalid_input", message: "insufficient credit is not a valid prompt value" }, credential)).toMatchObject({
      code: "provider-rejected", providerCode: "parameter_invalid_value", responseStatus: 400,
    });
  });

  it("잘못된 경로와 없는 작업을 서로 다른 providerCode로 유지한다", () => {
    for (const code of ["route_not_found", "task_not_found"]) {
      expect(mapMeshyFailure(404, { code, type: "not_found" }, credential)).toMatchObject({
        code: "provider-rejected", providerCode: code, retryable: false,
      });
    }
    expect(mapMeshyFailure(503, {}, credential)).toMatchObject({ code: "provider-unavailable", retryable: true });
  });

  it.each([
    [401, "authentication", false],
    [429, "rate-limited", true],
    [502, "provider-unavailable", true],
  ] as const)("새 type이나 null 오류 필드에서도 HTTP %s 분류를 유지한다", (status, code, retryable) => {
    for (const type of ["future_error_type", null]) {
      expect(mapMeshyFailure(status, { type, code: null, message: "Failure" }, credential)).toMatchObject({
        code, retryable, responseStatus: status,
      });
    }
  });

  it("알려진 입력 오류 type은 HTTP 상태보다 우선한다", () => {
    expect(mapMeshyFailure(502, { type: "invalid_input", code: "future_parameter_error" }, credential)).toMatchObject({
      code: "provider-rejected", retryable: false,
    });
  });

  it("오류에 포함된 키와 서명 URL을 숨긴다", () => {
    const failure = mapMeshyFailure(400, {
      type: "invalid_input", code: "parameter_invalid_value",
      message: `${credential} https://assets.example/model.glb?signature=private cannot be used`,
    }, credential);
    expect(failure.message).not.toContain(credential);
    expect(failure.message).not.toContain("signature=");
    expect(failure.message).toContain("[redacted-url]");
  });

  it("길이 제한 경계에 걸친 키와 URL도 전체를 가린 뒤 잘라낸다", () => {
    const messagePrefix = `${"x".repeat(228)} `;
    const codePrefix = `${"x".repeat(108)} `;
    const detail = {
      type: "invalid_input", code: `${codePrefix}${credential}`, message: `${messagePrefix}${credential}`,
    };
    for (const failure of [mapMeshyFailure(400, detail, credential), mapMeshyTaskFailure(detail, credential)]) {
      expect(failure.message).toBe(`${messagePrefix}[redacted]`);
      expect(failure.providerCode).toBe(`${codePrefix}[redacted]`);
      expect(failure.message).not.toContain(credential.slice(0, 10));
      expect(failure.providerCode).not.toContain(credential.slice(0, 10));
    }

    const urlPrefix = `${"x".repeat(235)} `;
    const withUrl = { code: null, type: null, message: `${urlPrefix}https://assets.example/model.glb?signature=private` };
    for (const failure of [mapMeshyFailure(400, withUrl, credential), mapMeshyTaskFailure(withUrl, credential)]) {
      expect(failure.message).toBe(`${urlPrefix}[redacted-url]`.slice(0, 240));
      expect(failure.message).not.toContain("http");
    }

    const withType = { code: null, type: `${codePrefix}${credential}`, message: "Failure" };
    expect(mapMeshyFailure(400, withType, credential).providerCode).toBe(`${codePrefix}[redacted]`);
    expect(mapMeshyTaskFailure(withType, credential).providerCode).toBe(`${codePrefix}[redacted]`);
  });

  it("실패한 작업은 code가 null이어도 원인을 보존하고 자동 재시도하지 않는다", () => {
    const failure = mapMeshyTaskFailure({
      type: "service_unavailable", code: null, message: `Unavailable for ${credential}`, doc_url: null,
    }, credential);
    expect(failure).toMatchObject({ code: "generation-failed", providerCode: "service_unavailable", retryable: false });
    expect(failure.message).not.toContain(credential);
    expect(mapMeshyTaskFailure({ type: "invalid_input", code: "model_missing_texture" }, credential)).toMatchObject({
      providerCode: "model_missing_texture", retryable: false,
    });
    expect(mapMeshyTaskFailure(null, credential, "CANCELED")).toMatchObject({
      code: "generation-failed", providerCode: "CANCELED", retryable: false,
    });
  });

  it.each([
    ["5", 5_000], ["1.5", 1_500], ["0", 1_000], ["999", 300_000],
    [null, null], [undefined, null], ["", null], [" ", null], ["invalid", null], ["-1", null],
  ])("Retry-After %s를 제한된 대기 시간으로 읽는다", (header, expected) => {
    expect(parseMeshyRetryAfterMs(header)).toBe(expected);
  });
});
