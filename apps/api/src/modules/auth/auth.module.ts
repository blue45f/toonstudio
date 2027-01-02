import { Module } from "@nestjs/common";

import { MembershipWalletModule } from "../membership-wallet/membership-wallet.module";
import { OrganizationSsoModule } from "../organization-sso/organization-sso.module";
import { StudioRealtimeRevocationModule } from "../../platform/adapters/studio-realtime-revocation/studio-realtime-revocation.module";
import { UpstashCoordinationModule } from "../../platform/adapters/upstash-coordination/upstash-coordination.module";
import { UPSTASH_COORDINATION_PORT } from "../../platform/adapters/upstash-coordination/upstash-coordination.port";

import { resolveAuthClientIpPolicy } from "./auth-client-ip";
import {
  resolveAuthRateLimitConfig,
  type AuthRateLimitConfig,
} from "./auth-rate-limit.config";
import { PrivateObjectStorageModule } from "../../platform/adapters/private-object-storage/private-object-storage.module";
import { AccountDeletionPurgeWorker } from "./account-deletion-purge";
import { AccountObjectDeletionWorker } from "./account-object-deletion";
import { AppleRefreshTokenRevocationWorker } from "./apple-refresh-token";
import { AuthController } from "./auth.controller";
import { KakaoUnlinkWebhookController } from "./kakao-unlink-webhook.controller";
import { NaverUnlinkWebhookController } from "./naver-unlink-webhook.controller";
import {
  AUTH_CLIENT_IP_POLICY,
  AUTH_RATE_LIMIT_CONFIG,
} from "./auth.tokens";

const authRateLimitConfig: AuthRateLimitConfig = resolveAuthRateLimitConfig(
  process.env
);
const upstashCoordinationModule = authRateLimitConfig.distributed
  ? UpstashCoordinationModule.fromEnvironment(process.env)
  : null;
const privateObjectStorageModule =
  PrivateObjectStorageModule.fromEnvironment(process.env);

@Module({
  imports: [
    MembershipWalletModule,
    OrganizationSsoModule,
    StudioRealtimeRevocationModule,
    ...(upstashCoordinationModule ? [upstashCoordinationModule] : []),
    ...(privateObjectStorageModule ? [privateObjectStorageModule] : []),
  ],
  providers: [
    AccountDeletionPurgeWorker,
    AccountObjectDeletionWorker,
    AppleRefreshTokenRevocationWorker,
    ...(
      upstashCoordinationModule
        ? []
        : [{ provide: UPSTASH_COORDINATION_PORT, useValue: null }]
    ),
    {
      provide: AUTH_RATE_LIMIT_CONFIG,
      useFactory: () => resolveAuthRateLimitConfig(process.env),
    },
    {
      provide: AUTH_CLIENT_IP_POLICY,
      useFactory: () => resolveAuthClientIpPolicy(process.env),
    },
  ],
  controllers: [
    AuthController,
    KakaoUnlinkWebhookController,
    NaverUnlinkWebhookController,
  ],
})
export class AuthModule {}
