/**
 * 로그인 페이지 첫 포커스 정책.
 *
 * 터치 기기에서 입력에 자동으로 포커스를 주면 화면 키보드가 올라와 로그인 버튼과 가입 탭을 가린다.
 * 그래서 정밀 포인터(마우스·트랙패드)가 주 입력일 때만 이메일 입력에 먼저 포커스를 둔다.
 */
export function shouldAutoFocusAuthPage(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(pointer: fine)").matches;
  } catch {
    return false;
  }
}
