import { Module } from "@nestjs/common";
import { dbPool } from "../../platform/database";
import { OrganizationSsoController } from "./organization-sso.controller";
import {
  ORGANIZATION_SSO_FETCH, ORGANIZATION_SSO_POOL, OrganizationSsoRepository,
} from "./organization-sso.repository";

/** 조직 SSO 설정·로그인. 인증 모듈(AuthModule)이 비밀번호 로그인 차단을 위해 가져간다. */
export const ORGANIZATION_SSO_PASSWORD_GUARD = "ORGANIZATION_SSO_PASSWORD_GUARD";

@Module({
  controllers: [OrganizationSsoController],
  providers: [
    { provide: ORGANIZATION_SSO_POOL, useValue: dbPool },
    { provide: ORGANIZATION_SSO_FETCH, useValue: fetch },
    OrganizationSsoRepository,
    {
      provide: ORGANIZATION_SSO_PASSWORD_GUARD,
      useFactory: (repository: OrganizationSsoRepository) =>
        (userId: string) => repository.isPasswordLoginBlockedForUser(userId),
      inject: [OrganizationSsoRepository],
    },
  ],
  exports: [OrganizationSsoRepository, ORGANIZATION_SSO_PASSWORD_GUARD],
})
export class OrganizationSsoModule {}
