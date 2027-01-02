import type { AvatarPreset } from "@toonstudio/contracts/avatar";

import { AUTH_SERVICE_UNAVAILABLE_MESSAGE } from "@/shared/lib/auth-service-availability";
import { translateBilingualPair, translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";

export const AUTH_FORM_SCOPE = "domains.auth.components.auth.modal";

/**
 * 폼이 상태(err·imageErr)나 검증 결과(zod)로 들고 있다가 그리는 오류 원문. 렌더 시점에 authFormMessage로 푼다.
 * 서버가 보낸 문구(readSignInError 등)는 짝이 없으므로 받은 그대로 그린다.
 */
export const AUTH_FORM_MESSAGE_EN: Readonly<Record<string, string>> = {
  "이메일을 입력해 주세요.": "Enter your email.",
  "이메일 형식을 확인해 주세요.": "Check the email format.",
  "비밀번호를 입력해 주세요.": "Enter your password.",
  "비밀번호가 너무 길어요. 128자 이하로 입력해 주세요.": "That password is too long. Use 128 characters or fewer.",
  "비밀번호는 15자 이상이어야 해요.": "Your password needs at least 15 characters.",
  "만 14세 이상인지 확인해 주세요. 베타 기간에는 만 14세 미만 가입을 받지 않아요.": "Confirm you are 14 or older. Sign-up is limited to ages 14 and up during the beta.",
  "이메일 또는 비밀번호를 확인해 주세요.": "Check your email or password.",
  "이메일 인증을 완료한 뒤 로그인해 주세요.": "Verify your email, then sign in.",
  "문제가 발생했어요. 다시 시도해 주세요.": "Something went wrong. Please try again.",
  "이메일을 먼저 입력해 주세요.": "Enter your email first.",
  "메일 요청 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.": "We couldn't reach the email server. Please try again in a moment.",
  "PNG, JPG, WebP 이미지만 업로드할 수 있어요.": "You can upload PNG, JPG, or WebP images only.",
  "이미지는 180KB 이하로 올려 주세요.": "Keep the image at 180 KB or smaller.",
  "이미지를 읽을 수 없어요. 다른 파일을 선택해 주세요.": "We couldn't read that image. Choose another file.",
  // 아래 둘은 signIn("credentials")이 돌려주는 오류다(auth-session-store, auth-service-availability).
  [AUTH_SERVICE_UNAVAILABLE_MESSAGE]: "The sign-in service is temporarily down. Please try again in a moment.",
  "로그인 서버에 연결하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.":
    "We couldn't reach the sign-in server. Check your network and try again.",
};

/** 가입 화면 아바타 프리셋의 영어 이름·설명(id별). 원문은 계약 패키지의 한국어 name·tone이다. */
export const AUTH_AVATAR_EN: Readonly<Record<string, { readonly name: string; readonly tone: string }>> = {
  "ember-index": { name: "First Spark", tone: "Leaves sharp reviews and finds" },
  "midnight-archive": { name: "Midnight Stacks", tone: "Quietly picks a binge read after midnight" },
  "deep-route": { name: "Deep Route", tone: "Tracks originals and adaptations across platforms" },
  "mint-signal": { name: "Mint Signal", tone: "Never misses free episodes or wait-for-free timing" },
  "rose-comment": { name: "Scene Collector", tone: "Remembers striking panels and lines" },
  "golden-run": { name: "Binge Notes", tone: "Reads finished and long-running series steadily" },
};

/**
 * 로그인·가입 폼의 영어 문구. 폼은 한국어 원문을 키로 쓰는데, 실행 시 번역 묶음이 없으면(오프라인·API 장애)
 * 영어 화면에 한국어가 그대로 남았다. 원문마다 영어를 짝지어 두어 번역 묶음 없이도 영어로 나오게 한다.
 */
export const AUTH_FORM_EN: Readonly<Record<string, string>> = {
  "로그인 창 닫기": "Close sign-in",
  "다시 만나 반가워요": "Welcome back",
  "계정 만들기": "Create your account",
  "로그인하면 서재와 작품 목록을 다른 기기에서도 볼 수 있어요.": "Sign in to see your library and work list on other devices.",
  "계정을 만들면 서재와 작품 목록이 계정에 저장돼요.": "With an account, your library and work list are saved to it.",
  "로그인 방식": "Sign-in method",
  "로그인": "Sign in",
  "회원가입": "Sign up",
  "이메일 가입과 인증 메일 발송은 아직 준비 중이에요. 기존 계정은 아래에서 로그인할 수 있고, 소셜 로그인은 설정된 서비스에서 시도할 수 있어요.":
    "Email sign-up and verification emails aren't ready yet. You can sign in to an existing account below, or try social sign-in with a service that's set up.",
  "이메일 서비스 다시 확인": "Check the email service again",
  "닉네임": "Nickname",
  "표시할 이름을 입력하세요": "Enter a display name",
  "프로필 꾸미기": "Profile details",
  "다른 방법": "Other options",
  "열기": "Open",
  "접기": "Close",
  "아바타": "Avatar",
  "추천": "Suggested",
  "이미지 업로드": "Upload image",
  "제거": "Remove",
  "PNG/JPG/WebP · 180KB 이하": "PNG/JPG/WebP · up to 180 KB",
  "{v0} 아바타 선택": "Choose the {v0} avatar",
  "이메일": "Email",
  "name@example.com": "name@example.com",
  "비밀번호": "Password",
  "15자 이상": "At least 15 characters",
  "안전한 비밀번호를 입력하세요": "Enter a strong password",
  "비밀번호를 입력하세요": "Enter your password",
  "비밀번호 숨기기": "Hide password",
  "비밀번호 표시": "Show password",
  "전송 중…": "Sending…",
  "인증 메일 다시 보내기": "Resend verification email",
  "비밀번호를 잊으셨나요?": "Forgot your password?",
  "처리 중…": "Working…",
  "가입하고 시작": "Sign up and start",
  "또는": "or",
  "소셜 로그인 확인 중…": "Checking social sign-in…",
  "다른 로그인 방법을 불러오지 못했어요.": "Couldn't load other sign-in options.",
  "다시 확인": "Check again",
  "카카오로 계속하기": "Continue with Kakao",
  "Google 로그인 설정 필요": "Google sign-in needs setup",
  "Google로 계속하기": "Continue with Google",
  "설정 필요": "Needs setup",
  "Google 로그인 설정이 아직 완료되지 않았어요. 지금은 이메일 로그인을 이용해 주세요.":
    "Google sign-in isn't set up yet. Please sign in with email for now.",
  "네이버로 계속하기": "Continue with Naver",
  "GitHub로 계속하기": "Continue with GitHub",
  "Apple로 계속하기": "Continue with Apple",
  "‘데모’ 표시는 실제 소셜 연동이 아직 설정되지 않아 체험용 계정으로 로그인된다는 뜻이에요.":
    "“Demo” means social sign-in isn't connected yet, so you'll be signed in to a trial account.",
  "회사 계정으로 로그인": "Sign in with a company account",
  "공용 기기에서는 작업이 끝나면 로그아웃해 주세요.": "On a shared device, sign out when you're done.",
};

/**
 * 폼 문구 하나. 영어 짝이 있으면 ko/en 쌍으로 풀고(한국어 화면은 원문, 그 밖은 영어 또는 그 로케일 번역),
 * 없으면 기존 원문 번역 경로를 그대로 쓴다.
 */
export function authFormCopy(scope: string, sourceLocale: string, source: string): string {
  const en = sourceLocale === "ko" ? AUTH_FORM_EN[source] : undefined;
  return en ? translateBilingualPair(scope, source, en) : translateCurrentStaticSourceText(scope, sourceLocale, source);
}

/** 상태나 검증 결과로 들고 있던 오류 원문을 그릴 때 푼다. 짝이 없는 문구(서버가 보낸 문장)는 그대로 둔다. */
export function authFormMessage(source: string): string {
  const en = AUTH_FORM_MESSAGE_EN[source];
  return en ? translateBilingualPair(AUTH_FORM_SCOPE, source, en) : source;
}

/** 아바타 프리셋 이름·설명. 영어 짝이 없는 새 프리셋은 원문을 그대로 쓴다. */
export function authAvatarCopy(preset: Pick<AvatarPreset, "id" | "name" | "tone">): { name: string; tone: string } {
  const en = AUTH_AVATAR_EN[preset.id];
  if (!en) return { name: preset.name, tone: preset.tone };
  return {
    name: translateBilingualPair(`${AUTH_FORM_SCOPE}.avatar`, preset.name, en.name),
    tone: translateBilingualPair(`${AUTH_FORM_SCOPE}.avatar`, preset.tone, en.tone),
  };
}
