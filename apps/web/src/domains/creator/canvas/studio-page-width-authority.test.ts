import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const CREATOR = fileURLToPath(new URL("..", import.meta.url));

/**
 * 페이지마다 너비를 정할 수 있다. 너비를 받는 자리에 기본 너비 상수를 그대로 넘기면, 너비를 정한
 * 페이지의 오른쪽에서 커서와 스포이드, 정렬, 붙여넣기가 어긋난다. 기본값(`canvasW = CANVAS_W`)과
 * 템플릿을 그린 좌표계로 쓰는 것은 괜찮다.
 */
const DEFAULT_WIDTH_PASSED_AS_PAGE_WIDTH =
  /\b(?:canvasW|canvasWidth|canvasWidthPx|documentWidth|pageWidth)(?::\s*|=\{)(?:CANVAS_W|STUDIO_CANVAS_WIDTH|STUDIO_DEFAULT_CANVAS_WIDTH)\b/gu;

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name) ? [path] : [];
  });
}

describe("페이지 너비를 넘기는 자리", () => {
  it("기본 너비 상수가 아니라 그 페이지의 너비(studioPageCanvasWidth)를 넘긴다", () => {
    const found = sources(CREATOR).flatMap((path) => {
      const text = readFileSync(path, "utf8");
      return [...text.matchAll(DEFAULT_WIDTH_PASSED_AS_PAGE_WIDTH)].map((match) =>
        `${relative(CREATOR, path)}:${text.slice(0, match.index).split("\n").length} ${match[0]}`);
    });
    expect(found).toEqual([]);
  });

  it("상수를 넘기는 두 가지 모양을 알아본다", () => {
    const hits = (text: string) => [...text.matchAll(DEFAULT_WIDTH_PASSED_AS_PAGE_WIDTH)].length;
    expect(hits("createCanvasImageElement({ canvasWidth: CANVAS_W, canvasHeight })")).toBe(1);
    expect(hits("<Inspector documentWidth={STUDIO_CANVAS_WIDTH} />")).toBe(1);
    expect(hits("function place({ canvasW = CANVAS_W }: Props) {}")).toBe(0);
  });
});
