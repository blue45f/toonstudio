import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { describeReadFailure, describeUnexpectedError, escapeForTerminal, isEntryPoint } from "./inspect-chunked-common.mts";

describe("isEntryPoint", () => {
  it("실제 경로끼리 비교해 심볼릭 링크로 실행해도 진입점으로 알아보고, 다른 파일·없는 경로·인자 없음은 아니다", () => {
    const directory = mkdtempSync(join(tmpdir(), "inspect-entry-test-"));
    try {
      const target = join(directory, "tool.mts");
      const other = join(directory, "other.mts");
      const link = join(directory, "link.mts");
      writeFileSync(target, "");
      writeFileSync(other, "");
      symlinkSync(target, link);
      const moduleUrl = pathToFileURL(target).href;

      expect(isEntryPoint(moduleUrl, target)).toBe(true);
      expect(isEntryPoint(moduleUrl, link)).toBe(true);
      expect(isEntryPoint(moduleUrl, other)).toBe(false);
      expect(isEntryPoint(moduleUrl, join(directory, "missing.mts"))).toBe(false);
      expect(isEntryPoint(moduleUrl, undefined)).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("escapeForTerminal", () => {
  it("화면 제어·줄 위조·방향 바꾸기에 쓰일 수 있는 문자를 \\u 표기로 바꾸고 나머지는 그대로 둔다", () => {
    expect(escapeForTerminal("evil\u001b[2Jtable")).toBe("evil\\u001b[2Jtable");
    expect(escapeForTerminal("a\nb\rc\u2028d\u202ee\u0085f")).toBe("a\\u000ab\\u000dc\\u2028d\\u202ee\\u0085f");
    expect(escapeForTerminal("레이어 😀 Layer_1")).toBe("레이어 😀 Layer_1");
  });

  it("이미 이스케이프한 문자열에 다시 써도 같다", () => {
    const once = escapeForTerminal("x\u0007y");
    expect(escapeForTerminal(once)).toBe(once);
  });
});

describe("describeReadFailure", () => {
  it("오류 코드로만 원인을 적고 OS 오류 문구의 경로는 싣지 않는다", () => {
    const error = Object.assign(new Error("ENOENT: no such file or directory, open '/home/someone/비밀/sample.clip'"), { code: "ENOENT" });
    const text = describeReadFailure(error);

    expect(text).toBe("읽기 실패(ENOENT): 파일이 없다. 경로와 권한을 확인한 뒤 다시 실행하라");
    expect(text).not.toContain("/home");
    expect(text).not.toContain("비밀");
  });

  it("모르는 코드는 알 수 없는 원인으로, 코드 모양이 아닌 값은 코드 없이 적는다", () => {
    expect(describeReadFailure(Object.assign(new Error("x"), { code: "EWHATEVER" }))).toBe("읽기 실패(EWHATEVER): 알 수 없는 원인이다. 경로와 권한을 확인한 뒤 다시 실행하라");
    expect(describeReadFailure(Object.assign(new Error("x"), { code: "bad\ncode /etc" }))).toBe("읽기 실패: 알 수 없는 원인이다. 경로와 권한을 확인한 뒤 다시 실행하라");
    expect(describeReadFailure("문자열 오류 /tmp/a")).toBe("읽기 실패: 알 수 없는 원인이다. 경로와 권한을 확인한 뒤 다시 실행하라");
  });

  it("코드 없는 RangeError는 메모리 부족으로 적는다", () => {
    expect(describeReadFailure(new RangeError("Array buffer allocation failed"))).toBe("읽기 실패: 메모리가 부족하다. 더 작은 파일로 시도하라");
  });
});

describe("describeUnexpectedError", () => {
  it("예외 이름만 싣고 메시지는 싣지 않는다", () => {
    const text = describeUnexpectedError(new TypeError("파일 속 이름 \u001b[31m비밀"));

    expect(text).toContain("예상 밖 오류(TypeError)");
    expect(text).not.toContain("비밀");
    expect(text).not.toContain("\u001b");
  });

  it("이름이 식별자 모양이 아니거나 Error가 아니면 알 수 없는 예외로 적는다", () => {
    const odd = new Error("m");
    odd.name = "이상한\n이름";
    expect(describeUnexpectedError(odd)).toContain("예상 밖 오류(알 수 없는 예외)");
    expect(describeUnexpectedError(42)).toContain("예상 밖 오류(알 수 없는 예외)");
  });
});
