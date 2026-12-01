/**
 * 청크형 SQLite 문서 검사 CLI 둘(`inspect-chunked-container.mts`, `inspect-chunked-document.mts`)이 함께 쓰는 출력 안전 장치.
 *
 * - 파일에서 나온 문자열(표·열 이름, 진단 문구, 파일명)은 터미널에 그대로 쓰지 않는다. 제어 문자를 `\uXXXX`로 바꿔 화면 제어 시퀀스와 줄 위조를 막는다.
 * - 읽기 실패는 OS가 만든 오류 문구(사용자가 준 경로가 들어 있다) 대신 오류 코드만으로 한글 안내를 만든다.
 * - 예상 밖 예외는 이름만 알린다. 예외 메시지는 파일 내용을 담을 수 있다.
 * - 진입점 판정은 심볼릭 링크로 실행해도 어긋나지 않는다.
 */

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { escapeDiagnosticText } from "../packages/studio-format-gateway/src/chunked-sqlite-issues.ts";

/**
 * 파일에서 나온 한 줄짜리 문자열을 출력해도 안전하게 만든다. 라이브러리가 진단 문구에 싣는 문자열과 같은 규칙이다(`escapeDiagnosticText`): C0·DEL·C1
 * 제어 문자, 줄·문단 구분자, 양방향 제어 문자, 보이지 않는 서식 문자, 변형 선택자, 태그 문자, 짝 없는 서로게이트를 `\uXXXX`(소문자 16진 4자리,
 * U+FFFF를 넘으면 `\u{…}`)로 바꾸고 나머지는 그대로 둔다. 이미 이스케이프한 문자열에 다시 써도 결과가 같다.
 */
export const escapeForTerminal: (text: string) => string = escapeDiagnosticText;

/** 오류 코드로 풀어 쓰는 읽기 실패 원인. 코드에 없는 값은 "알 수 없는 원인"으로 적는다. */
const READ_FAILURE_REASONS: ReadonlyMap<string, string> = new Map([
  ["ENOENT", "파일이 없다"],
  ["ENOTDIR", "경로의 중간이 디렉터리가 아니다"],
  ["EISDIR", "파일이 아니라 디렉터리다"],
  ["EACCES", "읽기 권한이 없다"],
  ["EPERM", "읽기 권한이 없다"],
  ["ELOOP", "심볼릭 링크가 순환한다"],
  ["ENAMETOOLONG", "경로가 너무 길다"],
  ["EMFILE", "열려 있는 파일이 너무 많다"],
  ["ENFILE", "열려 있는 파일이 너무 많다"],
  ["EIO", "입출력 오류가 났다"],
  ["ERR_FS_FILE_TOO_LARGE", "파일이 한 번에 읽을 수 있는 크기(2 GiB)를 넘는다"],
]);

const ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,39}$/u;
const ERROR_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/u;

/**
 * 파일 읽기 실패를 한글로 설명한다. Node의 오류 문구는 `open '<사용자가 준 경로>'`처럼 경로를 담으므로 싣지 않고, 오류 코드(`ENOENT` 등)로만
 * 원인을 적는다.
 */
export function describeReadFailure(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? (error as { readonly code?: unknown }).code : undefined;
  if (typeof code === "string" && ERROR_CODE_PATTERN.test(code)) {
    return `읽기 실패(${code}): ${READ_FAILURE_REASONS.get(code) ?? "알 수 없는 원인이다"}. 경로와 권한을 확인한 뒤 다시 실행하라`;
  }
  if (error instanceof RangeError) return "읽기 실패: 메모리가 부족하다. 더 작은 파일로 시도하라";
  return "읽기 실패: 알 수 없는 원인이다. 경로와 권한을 확인한 뒤 다시 실행하라";
}

/**
 * 이 모듈이 명령줄에서 직접 실행됐는지. `import.meta.url`과 `process.argv[1]`을 실제 경로끼리 비교하므로 심볼릭 링크로 실행해도 맞다
 * (URL 문자열을 그대로 비교하면 링크로 실행했을 때 아무것도 하지 않고 종료 코드 0으로 끝난다).
 */
export function isEntryPoint(moduleUrl: string, argv1: string | undefined): boolean {
  if (argv1 === undefined) return false;
  try {
    return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(argv1);
  } catch {
    return false;
  }
}

/** 파일 하나를 검사하다 난 예상 밖 예외를 이름만으로 알린다. 메시지와 스택은 파일 내용을 담을 수 있어 싣지 않는다. */
export function describeUnexpectedError(error: unknown): string {
  const name = error instanceof Error && ERROR_NAME_PATTERN.test(error.name) ? error.name : "알 수 없는 예외";
  return `예상 밖 오류(${name}): 도구의 결함일 수 있다. 같은 파일로 다시 실행해 재현되면 파일을 공유하지 말고 오류 이름과 함께 알려 달라`;
}
