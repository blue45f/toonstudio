import { BadRequestException } from "@nestjs/common";

export const AGE_POLICY_VERSION = "age-14-beta-draft-1";

export interface AuthPayload {
  email?: unknown;
  password?: unknown;
  name?: unknown;
  avatar?: unknown;
  image?: unknown;
  token?: unknown;
  ageConfirmed?: unknown;
}

export function assertAgeConfirmed(ageConfirmed: unknown): void {
  if (ageConfirmed !== true) {
    throw new BadRequestException({
      code: "age_confirmation_required",
      error: "만 14세 이상인지 확인해 주세요. 베타 기간에는 만 14세 미만 가입을 받지 않아요.",
    });
  }
}
