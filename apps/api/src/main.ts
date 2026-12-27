import "./load-env"; // 반드시 첫 import — apps/api/src/platform/database가 DATABASE_URL을 읽기 전에 .env.local 주입
import "reflect-metadata";
import { RequestMethod } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";

import { CapabilityWorkerAppModule } from "./capability-worker-app.module";
import { ZodValidationPipe } from "./platform/http/zod-validation.pipe";
import { configureApiBodyParserBoundary } from "./config/api-body-parser-boundary";
import { configureApiMetrics } from "./config/api-metrics";
import { configureCors } from "./config/cors";
import { validateEnv } from "./config/env";
import { createEdgeOriginAuthMiddleware } from "./config/edge-origin-auth";
import { resolvePaymentRuntimeSummary } from "./config/payment-runtime-observability";
import {
  createApiRuntimeRoleGuard,
  resolveApiRuntimeRole,
} from "./config/runtime-role";
import { createApiSecurityHeadersMiddleware } from "./config/security-headers";
import { createCsrfProtectionMiddleware } from "./csrf-middleware";
import { BACKEND_CAPABILITY_GATEWAY_PATH } from "./platform/adapters/backend-capabilities/backend-capability-gateway-contract";
import { resolveBackendCapabilityPolicy } from "./platform/adapters/backend-capabilities/backend-capability-policy";
import { BACKEND_CAPABILITY_WORKER_HEALTH_PATH } from "./platform/adapters/backend-capabilities/backend-capability-worker-health.controller";
import {
  createStudioLivePostgresIoAdapter,
  type StudioLivePostgresIoAdapter,
} from "./realtime/studio-postgres-io.adapter";
import { resolveRequestClientIp } from "./modules/auth/auth-client-ip";
import { createApiRateLimitMiddleware } from "./platform/http/api-rate-limit";
import { sessionAuth } from "./session-middleware";

async function bootstrap() {
  // env 검증(NON-FATAL) — load-env 이후라 .env.local 주입이 반영된다. 실패해도 부팅은 계속.
  validateEnv();
  const runtimeRole = resolveApiRuntimeRole(process.env);
  const capabilityWorkerPolicy = runtimeRole === "capability-worker"
    ? resolveBackendCapabilityPolicy(process.env)
    : null;
  // 기본 본문 파서(100kb) 대신 직접 등록 — 창작 스튜디오가 data-URL 이미지(페이지/문서)를 전송하므로 한도를 키운다.
  // bufferLogs: nestjs-pino 로거가 준비되기 전 로그를 버퍼링했다가 useLogger 이후 flush 한다.
  const rootModule =
    runtimeRole === "capability-worker"
      ? CapabilityWorkerAppModule
      : (await import("./app.module")).AppModule;
  const app = await NestFactory.create(rootModule, { bodyParser: false, bufferLogs: true });
  await configureApiMetrics(app, runtimeRole);
  app.useLogger(app.get(Logger)); // 전역 로거를 nestjs-pino 로 교체(예외 필터의 5xx 로깅도 이걸 사용)
  app.enableShutdownHooks();
  app.use(createApiSecurityHeadersMiddleware(process.env));
  app.use(createEdgeOriginAuthMiddleware(process.env));
  if (runtimeRole !== "capability-worker") {
    configureCors(app); // 구성된 웹 Origin의 preflight를 로컬·Render에서 동일하게 처리
  }
  app.use(createApiRuntimeRoleGuard(process.env));
  if (runtimeRole === "capability-worker") {
    configureApiBodyParserBoundary(app, capabilityWorkerPolicy);
  } else {
    app.use(sessionAuth); // x-user-id 서명 토큰 검증 → 실제 userId로 치환(미인증이면 제거)
    app.use(createApiRateLimitMiddleware({
      resolveClientIp: (request) => resolveRequestClientIp(request as never),
    }));
    app.use(createCsrfProtectionMiddleware(process.env));
    configureApiBodyParserBoundary(app, null);
  }
  app.setGlobalPrefix("api", {
    exclude: [
      { path: BACKEND_CAPABILITY_GATEWAY_PATH, method: RequestMethod.ALL },
      {
        path: BACKEND_CAPABILITY_WORKER_HEALTH_PATH,
        method: RequestMethod.GET,
      },
    ],
  });
  // 표준 Zod 검증 파이프. createZodDto DTO 만 검증하고 그 외(@Body() body: unknown)는 통과.
  app.useGlobalPipes(new ZodValidationPipe());

  let studioLiveAdapter: StudioLivePostgresIoAdapter | null = null;
  try {
    // 명시적으로 postgres 모드를 선택한 장기 실행 API에서만 클러스터 adapter를 장착한다.
    studioLiveAdapter =
      runtimeRole === "capability-worker"
        ? null
        : await createStudioLivePostgresIoAdapter(app, process.env, {
            logger: app.get(Logger),
          });
    if (studioLiveAdapter) app.useWebSocketAdapter(studioLiveAdapter);

    // PaaS(Render/Railway/Fly 등)는 PORT를 주입한다. 로컬은 NEST_API_PORT, 둘 다 없으면 4001.
    const port = Number(process.env.PORT ?? process.env.NEST_API_PORT ?? "4001");
    const host = process.env.NEST_API_HOST?.trim() || "0.0.0.0";
    await app.listen(port, host);
    console.log(`Nest backend started on ${host}:${port}`);
    if (runtimeRole !== "capability-worker") {
      console.log(JSON.stringify({
        event: "payment-runtime-ready",
        ...resolvePaymentRuntimeSummary(process.env),
      }));
    }
  } catch (error) {
    // app.close()가 이미 adapter.close()를 호출했더라도 disposePool()은 멱등이다. listen 이전
    // 실패에서도 preflight용 전용 풀을 남기지 않는다.
    try {
      await app.close();
    } finally {
      await studioLiveAdapter?.disposePool();
    }
    throw error;
  }
}

void bootstrap();
