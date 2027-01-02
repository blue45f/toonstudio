/**
 * 만 14세 이상 자기확인(베타 초안, 법률 검토 전).
 * 가입 확정 시점(이메일 가입 신청·인증 확정)에만 요구하고,
 * 기존 계정 복구(비밀번호 재설정)에는 요구하지 않는다.
 */
export const AGE_CONFIRMATION_POLICY_VERSION = "age-14-beta-draft-1";

export function ageConfirmationRequiredBody(): {
  code: string;
  error: string;
} {
  return {
    code: "age_confirmation_required",
    error: "만 14세 이상인지 확인해 주세요. 베타 기간에는 만 14세 미만 가입을 받지 않아요.",
  };
}
