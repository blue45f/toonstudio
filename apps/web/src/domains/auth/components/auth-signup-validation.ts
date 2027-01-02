export function validateSignupPrerequisites(
  ageConfirmed: boolean,
  password: string,
): string | null {
  if (!ageConfirmed) {
    return "만 14세 이상인지 확인해 주세요. 베타 기간에는 만 14세 미만 가입을 받지 않아요.";
  }
  if (Array.from(password).length < 15) {
    return "비밀번호는 15자 이상이어야 해요.";
  }
  return null;
}
