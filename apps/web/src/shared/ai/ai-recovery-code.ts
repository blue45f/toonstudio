export type AiRecoveryCode =
  | "login_required"
  | "not_configured"
  | "invalid_input"
  | "network_error"
  | "http_error"
  | "free_exhausted"
  | "parse_error";

/** 안내 문장만으로 다음에 할 일을 고른다. 안내가 화면 언어로 오므로 한국어와 영어 문장을 함께 본다. */
export function inferAiRecoveryCode(
  message: string,
  explicit?: AiRecoveryCode | null,
): AiRecoveryCode {
  if (explicit) return explicit;
  if (/로그인.*무료 AI|무료 AI.*로그인|FREE_AI_LOGIN_REQUIRED|sign in.*free AI|free AI.*sign in/iu.test(message)) {
    return "login_required";
  }
  if (/한도.*소진|무료.*소진|무료 경로.*(찼|없)|사용량.*모두|free.*exhausted/iu.test(message)) {
    return "free_exhausted";
  }
  if (/API 키.*(등록|연결)|AI 연결.*필요|설정에서.*연결|\bkey\b.*\bsettings\b/iu.test(message)) {
    return "not_configured";
  }
  if (/네트워크|연결할 수 없|오프라인|CORS|DNS|취소|\bnetwork\b|\boffline\b|could not connect|cancell?ed/iu.test(message)) {
    return "network_error";
  }
  if (/응답.*(형식|해석|읽지 못)|JSON|could not (?:read|parse|verify).*response|response format/iu.test(message)) return "parse_error";
  if (/입력|프롬프트.*입력|올바르지|\b(?:enter|describe|input)\b|\binvalid\b/iu.test(message)) return "invalid_input";
  return "http_error";
}
