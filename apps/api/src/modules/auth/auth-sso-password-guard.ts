import { HttpException, HttpStatus } from "@nestjs/common";

/**
 * 조직 SSO 필수(requireSso) 비밀번호 로그인 차단.
 * requireSso가 켜진 조직의 구성원(대표 제외)은 비밀번호 로그인을 쓸 수 없고
 * 회사 계정(SSO)으로만 들어올 수 있다. 대표는 잠금 방지용으로 면제된다:
 * IdP 설정이 잘못돼 구성원이 SSO로 못 들어올 때 대표가 설정을 고칠 수 있는
 * 유일한 통로라서, 대표까지 막으면 조직이 잠긴다.
 * guard가 없으면(모듈 미연결·테스트) 차단하지 않는다.
 */
export async function assertSsoPasswordLoginAllowed(
  userId: string,
  guard?: (userId: string) => Promise<boolean>,
): Promise<void> {
  if (guard && (await guard(userId))) {
    throw new HttpException(
      {
        code: "SSO_REQUIRED",
        error: "회사 계정(SSO)으로 로그인해 주세요. 비밀번호 로그인은 조직 설정으로 막혀 있어요.",
      },
      HttpStatus.FORBIDDEN,
    );
  }
}
