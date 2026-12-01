import { Module } from "@nestjs/common";

import { BackendCapabilitiesModule } from "../../platform/adapters/backend-capabilities/backend-capabilities.module";

import { healthReadinessRepositoryProvider } from "./health-readiness.repository";
import {
  HEALTH_RUNTIME_READINESS,
  NestHealthRuntimeReadiness,
} from "./health-runtime-readiness";
import { HealthController } from "./health.controller";
import {
  HEALTH_ENVIRONMENT,
  HealthService,
  type HealthEnvironment,
} from "./health.service";

@Module({
  imports: [BackendCapabilitiesModule],
  controllers: [HealthController],
  providers: [
    healthReadinessRepositoryProvider,
    NestHealthRuntimeReadiness,
    {
      provide: HEALTH_RUNTIME_READINESS,
      useExisting: NestHealthRuntimeReadiness,
    },
    {
      provide: HEALTH_ENVIRONMENT,
      useFactory: (): HealthEnvironment => process.env,
    },
    HealthService,
  ],
  // 장애 감지 모듈이 같은 프로세스의 readiness를 프로브한다.
  exports: [HealthService],
})
export class HealthModule {}
