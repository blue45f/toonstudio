// @vitest-environment jsdom
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { beforeAll, describe, expect, it, vi } from "vitest";

import { verifySvgSafety } from "../balloon-batch";
import { loadVelloWasm } from "../render";

describe("SVG 내보내기 CPU·브라우저 구조 검증", () => {
  beforeAll(async () => {
    await loadVelloWasm(await readFile(resolve(
      process.cwd(), "crates/studio-engine-vello/pkg/studio_engine_vello_bg.wasm",
    )));
  });

  it.each([
    '<svg onload = "alert(1)"></svg>',
    '<svg><path onclick="alert(1)" /></svg>',
    '<svg><image href="https://example.invalid/a.png" /></svg>',
    '<svg><path fill="url(https://example.invalid/a.svg#x)" /></svg>',
    '<svg><path style="fill:url(https://example.invalid/a.svg#x)" /></svg>',
    '<svg><g></svg>',
    '<svg xmlns="https://example.invalid"></svg>',
    '<?xml-stylesheet href="https://example.invalid/a.css"?><svg/>',
    '<!DOCTYPE svg><svg/>',
  ])("실행 구문·외부 참조·잘못된 XML을 양쪽 파서가 차단한다: %s", (svg) => {
    for (const useWasm of [false, true]) {
      const report = verifySvgSafety(svg, { useWasm });
      expect(report.safe).toBe(false);
      expect(report.issues.length).toBeGreaterThan(0);
    }
  });

  it("정적 한글·이모지 텍스트와 로컬 paint 참조를 허용하고 UTF-8 해시를 일치시킨다", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -4 120 80"><defs><linearGradient id="paint"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect x="-2" y="-4" width="120" height="80" fill="url(#paint)"/><text x="2" y="12">한글🙂</text></svg>';
    const dom = verifySvgSafety(svg, { useWasm: false });
    const wasm = verifySvgSafety(svg, { useWasm: true });
    for (const report of [dom, wasm]) {
      expect(report.safe).toBe(true);
      expect(report.elementCount).toBe(6);
      expect(report.maxDepth).toBe(4);
      expect(report.localReferenceCount).toBe(1);
      expect(report.hasTransparentBackground).toBe(false);
    }
    expect(dom.snapshotHashHex).toBe(wasm.snapshotHashHex);
  });

  it("XML 파서가 없는 실행 환경에서는 안전한 문서로 추정하지 않는다", () => {
    vi.stubGlobal("DOMParser", undefined);
    try {
      const report = verifySvgSafety("<svg><path /></svg>", { useWasm: false });
      expect(report.safe).toBe(false);
      expect(report.issues).toContain("xml-parser-unavailable");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
