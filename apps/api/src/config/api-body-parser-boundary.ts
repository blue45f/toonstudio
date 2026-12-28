import { json, urlencoded } from "express";
import { BRANCHING_NARRATIVE_MAX_BYTES } from "@toonstudio/contracts";
import { MAX_AI_OPERATIONS_BYTES } from "@toonstudio/contracts/ai-operations";
import { COMMUNITY_PARTICIPATION_MAX_BYTES } from "@toonstudio/contracts/community-participation";

import {
  BACKEND_CAPABILITY_GATEWAY_CONTENT_TYPE,
  BACKEND_CAPABILITY_GATEWAY_PATH,
} from "../platform/adapters/backend-capabilities/backend-capability-gateway-contract";
import {
  backendCapabilityWorkerParserLimitBytes,
  createBackendCapabilityWorkerPreBodyAdmission,
  verifyBackendCapabilityWorkerRawBody,
} from "../platform/adapters/backend-capabilities/backend-capability-worker-http-admission";

import type { BackendCapabilityPolicy } from "../platform/adapters/backend-capabilities/backend-capability-policy";
import type { INestApplication } from "@nestjs/common";
import type { Request, Response } from "express";

export const STUDIO_BRANCHING_HTTP_MAX_BYTES = BRANCHING_NARRATIVE_MAX_BYTES + 65_536;

/**
 * Installs the canonical Express body boundary. A capability worker authenticates and checks the
 * declared provider budget before JSON consumes a byte, then verifies the exact raw byte count in
 * the parser hook. The authoritative API retains its general JSON/urlencoded parser behavior.
 */
export function configureApiBodyParserBoundary(
  app: Pick<INestApplication, "use">,
  capabilityWorkerPolicy: BackendCapabilityPolicy | null,
): void {
  const gatewayContentType = BACKEND_CAPABILITY_GATEWAY_CONTENT_TYPE
    .toLowerCase()
    .split(";")[0]
    .trim();

  if (capabilityWorkerPolicy) {
    app.use(
      createBackendCapabilityWorkerPreBodyAdmission(capabilityWorkerPolicy),
    );
  } else {
    // 운영 보드는 공백·escape·chunked 입력도 수신 본문 자체를 2 MiB로 제한한다.
    // 스튜디오의 기존 16 MiB 입력 경계는 아래 공통 파서에 그대로 둔다.
    app.use(
      "/api/admin/ai-operations",
      json({ limit: MAX_AI_OPERATIONS_BYTES, type: ["application/json", gatewayContentType] }),
      urlencoded({ extended: true, limit: MAX_AI_OPERATIONS_BYTES }),
    );
    // 공개 설문과 철회는 JSON 변환 전 UTF-8 byte 수를 제한한다.
    app.use(
      "/api/community/participation",
      json({ limit: COMMUNITY_PARTICIPATION_MAX_BYTES, type: ["application/json", gatewayContentType] }),
      urlencoded({ extended: true, limit: COMMUNITY_PARTICIPATION_MAX_BYTES }),
    );
    // 인터랙티브 분기 서사 그래프는 1 MiB 본문 + 64 KiB JSON 외피 한도로 파싱 전에 제한한다.
    app.use(
      "/api/studio-branching",
      json({ limit: STUDIO_BRANCHING_HTTP_MAX_BYTES, type: ["application/json", gatewayContentType] }),
      urlencoded({ extended: true, limit: STUDIO_BRANCHING_HTTP_MAX_BYTES }),
    );
  }

  app.use(
    json({
      limit: capabilityWorkerPolicy
        ? backendCapabilityWorkerParserLimitBytes(capabilityWorkerPolicy)
        : "16mb",
      type: (request) => {
        const contentType = String(request.headers["content-type"] ?? "")
          .toLowerCase()
          .split(";")[0]
          .trim();
        if (capabilityWorkerPolicy) {
          return (request as Request).path === BACKEND_CAPABILITY_GATEWAY_PATH
            && contentType === gatewayContentType;
        }
        return contentType === "application/json"
          || contentType === gatewayContentType;
      },
      ...(capabilityWorkerPolicy
        ? {
            verify: (request, response, buffer) =>
              verifyBackendCapabilityWorkerRawBody(
                request as Request,
                response as Response,
                buffer,
              ),
          }
        : {}),
    }),
  );

  if (!capabilityWorkerPolicy) {
    app.use(urlencoded({ extended: true, limit: "16mb" }));
  }
}
