import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import { cards, stripSceneMotionStyles } from "./cards.mjs";

describe("정적 카드의 움직임 스타일 정리", () => {
  it("움직임 변수만 있는 스타일을 없애고 마지막 세미콜론 유무를 허용한다", () => {
    expect(stripSceneMotionStyles('<g style="--d:.2s;--t:1s"><path style="--p:;"/></g>'))
      .toBe("<g><path/></g>");
  });

  it("transform과 표시 스타일 및 잘못된 선언은 그대로 보존한다", () => {
    for (const style of [
      "transform:translateY(0)",
      "--d:.2s;opacity:.5",
      "--d:.2s;;",
      "--D:.2s",
      "--delay-step:.2s",
      "",
    ]) {
      const markup = `<g style="${style}"><path/></g>`;
      expect(stripSceneMotionStyles(markup)).toBe(markup);
    }
    expect(stripSceneMotionStyles('<g style="--d:.2s')).toBe('<g style="--d:.2s');
  });

  it("긴 실패 입력도 별도 프로세스의 제한 시간 안에 처리한다", () => {
    const moduleUrl = new URL("./cards.mjs", import.meta.url).href;
    const result = spawnSync(process.execPath, ["--input-type=module", "--eval", `
      import assert from "node:assert/strict";
      import { stripSceneMotionStyles } from ${JSON.stringify(moduleUrl)};
      const repeated = "--d:x".repeat(50_000);
      const unfinished = '<g style="' + repeated + ';">';
      const invalid = '<g style="' + repeated + ';;">';
      const unquoted = '<g style="' + repeated;
      assert.equal(stripSceneMotionStyles(unfinished), '<g>');
      assert.equal(stripSceneMotionStyles(invalid), invalid);
      assert.equal(stripSceneMotionStyles(unquoted), unquoted);
    `], { encoding: "utf8", timeout: 5_000 });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
  });

  it("마무리 카드 두 비율의 정적인 transform을 보존한다", () => {
    const finale = cards().filter(({ name }) => name.startsWith("finale-"));
    expect(finale).toHaveLength(2);
    for (const { svg } of finale) {
      expect(svg).toContain('style="transform:');
      expect(svg).not.toContain('style="--');
    }
  });
});
