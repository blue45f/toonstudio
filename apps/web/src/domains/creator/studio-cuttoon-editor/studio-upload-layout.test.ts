import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  STUDIO_UPLOAD_ACTION_DOCK_CLASS,
  STUDIO_UPLOAD_CONTAINER_CLASS,
  STUDIO_UPLOAD_PAGE_CONTROLS_CLASS,
  STUDIO_UPLOAD_PAGE_CONTROL_CLASS,
  STUDIO_UPLOAD_PAGE_LIST_CLASS,
  STUDIO_UPLOAD_PAGE_ROW_CLASS,
} from "../workspace/upload-layout";

describe("studio upload mobile layout contract", () => {
  it("40장 목록을 viewport 기반 독립 스크롤로 제한한다", () => {
    expect(STUDIO_UPLOAD_PAGE_LIST_CLASS).toContain("max-h-[min(52dvh,36rem)]");
    expect(STUDIO_UPLOAD_PAGE_LIST_CLASS).toContain("overflow-y-auto");
    expect(STUDIO_UPLOAD_PAGE_LIST_CLASS).toContain("overscroll-contain");
    expect(STUDIO_UPLOAD_PAGE_LIST_CLASS).toContain("[scrollbar-gutter:stable]");
    expect(STUDIO_UPLOAD_PAGE_ROW_CLASS).toContain("[content-visibility:auto]");
    expect(STUDIO_UPLOAD_PAGE_ROW_CLASS).toContain("[contain-intrinsic-size:auto_8.5rem]");
  });

  it("320px 행은 3개 조작을 별도 2행 grid에 놓고 coarse pointer 44px를 보장한다", () => {
    expect(STUDIO_UPLOAD_PAGE_ROW_CLASS).toContain(
      "grid-cols-[1.5rem_3.5rem_minmax(0,1fr)]"
    );
    expect(STUDIO_UPLOAD_PAGE_CONTROLS_CLASS).toContain("col-span-3");
    expect(STUDIO_UPLOAD_PAGE_CONTROLS_CLASS).toContain("grid-cols-3");
    // 모든 입력 장치에서 최소 44px이므로 coarse pointer도 같은 기준을 보장한다.
    const controlClasses = STUDIO_UPLOAD_PAGE_CONTROL_CLASS.split(/\s+/u);
    expect(controlClasses).toContain("min-h-11");
    expect(controlClasses).toContain("min-w-11");
  });

  it("모바일 저장 도크는 입력을 덮지 않고 도달한 뒤 상단 safe-area에 머문다", () => {
    expect(STUDIO_UPLOAD_CONTAINER_CLASS).toContain("pb-[calc(var(--site-float-base,5.75rem)+1.5rem)]");
    const containerClasses = STUDIO_UPLOAD_CONTAINER_CLASS.split(/\s+/u);
    expect(containerClasses).toContain("sm:pt-8");
    // A responsive block-axis shorthand could overwrite the mobile bottom inset.
    expect(containerClasses.filter((className) => /(?:^|:)(?:p|py|pb|pbe)-/u.test(className))).toEqual([
      "py-6",
      "pb-[calc(var(--site-float-base,5.75rem)+1.5rem)]",
      "min-[1180px]:pb-8",
    ]);
    const shellCss = readFileSync(new URL("../../../app/styles/sitewide-visual-ux.css", import.meta.url), "utf8");
    const entry = readFileSync(new URL("../../../app/main.tsx", import.meta.url), "utf8");
    expect(entry).toContain('import "./styles/sitewide-visual-ux.css"');
    expect(shellCss).toContain("--site-float-base: calc(1rem + env(safe-area-inset-bottom));");
    expect(shellCss).toContain(":root:has(nav[data-site-product]) { --site-float-base: calc(5.75rem + env(safe-area-inset-bottom)); }");
    expect(STUDIO_UPLOAD_ACTION_DOCK_CLASS).toContain("top-[calc(env(safe-area-inset-top)");
    expect(STUDIO_UPLOAD_ACTION_DOCK_CLASS).not.toContain("bottom-[calc(");
    expect(STUDIO_UPLOAD_ACTION_DOCK_CLASS).toContain("sticky");
    expect(STUDIO_UPLOAD_ACTION_DOCK_CLASS).toContain("lg:static");
  });
});
