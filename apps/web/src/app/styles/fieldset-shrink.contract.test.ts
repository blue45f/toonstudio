import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const globals = readFileSync(join(process.cwd(), "apps/web/src/app/styles/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");

describe("좁은 칸 안의 fieldset", () => {
  it("바탕 스타일에서 내용보다 좁아질 수 있게 해, 안의 단추가 칸 밖으로 밀리지 않는다", () => {
    expect(globals).toMatch(/@layer base \{[\s\S]*?\n {2}fieldset \{\s*min-width: 0;\s*\}[\s\S]*?\n\}/u);
  });
});
