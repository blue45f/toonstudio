import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { withLineBreaks } from "./text";

const WEB = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, WEB), "utf8");

describe("여러 줄 입력 칸의 안내", () => {
  it("번역 팩에 글자로 적힌 \\n을 모든 언어에서 줄바꿈으로 바꾼다", () => {
    const packs = readdirSync(new URL("public/i18n/studio/", WEB)).filter((file) => file.endsWith(".json"));
    expect(packs.length).toBeGreaterThan(70);
    for (const file of packs) {
      const { "studio.bubble.inputPlaceholder": text = "" } = JSON.parse(read(`public/i18n/studio/${file}`)) as Record<string, string>;
      const { "studio.bubble.inputPlaceholder": authored } = JSON.parse(read(`public/i18n/studio/bubble/${file}`)) as Record<string, string>;
      expect(authored, file).toBe(text);
      expect(text, file).not.toBe("");
      expect(withLineBreaks(text), file).not.toContain("\\");
      expect(withLineBreaks(text).split("\n"), file).toHaveLength(3);
    }
  });

  it("줄을 나눠 쓰는 안내 세 곳이 이 함수를 거친다", () => {
    const wrapped = [
      ["src/domains/creator/lettering/StudioBubbleToolPopoverBody.tsx", /placeholder=\{withLineBreaks\(localizeText\(t, "[^"]*", "studio\.bubble\.inputPlaceholder"/u],
      ["src/domains/creator/production-hub/ProductionWorkflowDesigner.tsx", /placeholder=\{withLineBreaks\(productionText\(/u],
      ["src/domains/creator/music/MusicCreateStep.tsx", /placeholder=\{withLineBreaks\(st\(/u],
    ] as const;
    for (const [path, pattern] of wrapped) expect(read(path).replace(/\s+/gu, " ").replace(/\( /gu, "("), path).toMatch(pattern);
  });
});
