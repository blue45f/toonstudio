import { BadRequestException, UnauthorizedException } from "@nestjs/common";

/**
 * 세션 미들웨어가 검증한 사용자 ID만 받는다. 클라이언트가 본문에 넣은
 * 작성자·소유자 식별자는 권한 근거로 쓰지 않는다.
 */
export function requireStudioEcosystemActor(
  userId: string | undefined,
): string {
  const actor = typeof userId === "string" ? userId.trim() : "";
  if (!actor || actor.length > 128) {
    throw new UnauthorizedException("로그인이 필요해요.");
  }
  return actor;
}

export function boundedText(
  value: unknown,
  label: string,
  maxLength: number,
  required = true,
): string {
  if (typeof value !== "string") {
    if (required) throw new BadRequestException(`${label} 정보가 필요해요.`);
    return "";
  }
  const trimmed = value.trim();
  if (required && !trimmed) {
    throw new BadRequestException(`${label} 정보가 필요해요.`);
  }
  if (trimmed.length > maxLength) {
    throw new BadRequestException(
      `${label}은(는) ${maxLength}자 이내로 입력해 주세요.`,
    );
  }
  return trimmed;
}

export function boundedInteger(
  value: unknown,
  label: string,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new BadRequestException(`${label} 값을 숫자로 입력해 주세요.`);
  }
  const rounded = Math.round(value);
  if (rounded < min || rounded > max) {
    throw new BadRequestException(
      `${label}은(는) ${min}~${max} 범위여야 해요.`,
    );
  }
  return rounded;
}
