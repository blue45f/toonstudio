import { HttpException, HttpStatus } from "@nestjs/common";

import {
  OAuthAccountBlockedError,
  OAuthAccountLinkRequiredError,
  OAuthAgeConfirmationRequiredError,
  OAuthIdentityAlreadyLinkedError,
  OAuthProviderAlreadyLinkedError,
} from "../../server/oauth";

import type { previewAccountMerge } from "./account-merge";

export const OAUTH_AUTHORIZATION_CODE_MAX_LENGTH = 8_192;

export function isValidOAuthAuthorizationCode(code: unknown): code is string {
  return (
    typeof code === "string"
    && code.length > 0
    && code.length <= OAUTH_AUTHORIZATION_CODE_MAX_LENGTH
  );
}

export function resolveOAuthErrorCode(error: unknown): string {
  return typeof error === "string" && /^[A-Za-z0-9._-]{1,80}$/u.test(error)
    ? error
    : "provider_error";
}

export function mapOAuthCallbackErrorToFragment(caught: unknown): string | null {
  if (caught instanceof OAuthAgeConfirmationRequiredError) return "age_confirmation_required";
  if (caught instanceof OAuthAccountLinkRequiredError) return "account_link_required";
  if (caught instanceof OAuthAccountBlockedError) return "account_blocked";
  if (caught instanceof OAuthIdentityAlreadyLinkedError) return "identity_already_linked";
  if (caught instanceof OAuthProviderAlreadyLinkedError) return "provider_already_linked";
  return null;
}

export function normalizeEmail(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .trim();
}

export function genericEmailDispatchResponse() {
  return {
    ok: true,
    message: "해당 이메일로 처리할 수 있는 계정이 있다면 안내 메일을 보냈어요.",
  } as const;
}

export function authRateLimitExceeded(): HttpException {
  return new HttpException(
    { error: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

export function buildAccountMergePreviewResponse(
  preview: Awaited<ReturnType<typeof previewAccountMerge>>,
) {
  return {
    ok: true,
    source: {
      name: preview.source.name,
      email: preview.source.email,
      providers: preview.source.providers,
      profile: preview.source.profile,
    },
    target: {
      name: preview.target.name,
      email: preview.target.email,
      providers: preview.target.providers,
      profile: preview.target.profile,
    },
    affectedRecordCount: preview.affectedRecordCount,
    deduplicatedRecordCount: preview.deduplicatedRecordCount,
    expiresAt: preview.expiresAt,
    warnings: preview.warnings,
  };
}
