// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StudioExportMoreSection } from "./StudioExportMoreSection";
import { StudioExportSection } from "./StudioExportSection";

afterEach(cleanup);

const surfaces = [
  ["자세히", (needs: boolean) => <StudioExportMoreSection changedCount={0} defaultOpen={needs}><p>안쪽</p></StudioExportMoreSection>],
  ["페이지 범위", (needs: boolean) => <StudioExportSection id="range" title="페이지 범위" defaultOpen={needs}><p>안쪽</p></StudioExportSection>],
] as const;

describe.each(surfaces)("%s 접기", (_name, surface) => {
  it("문제가 생기면 펼치고, 문제가 풀려도 작업하던 칸을 닫지 않는다", () => {
    const view = render(surface(false));
    const details = view.container.querySelector("details");
    expect(details?.open).toBe(false);
    view.rerender(surface(true));
    expect(details?.open).toBe(true);
    view.rerender(surface(false));
    expect(details?.open).toBe(true);
  });

  it("사용자가 접으면 접힌 채로 두고, 새 문제가 생기면 다시 펼친다", async () => {
    const view = render(surface(true));
    const details = view.container.querySelector("details");
    if (!details) throw new Error("접기가 없습니다");
    details.open = false;
    await waitFor(() => expect(details.open).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 0));
    view.rerender(surface(false));
    expect(details.open).toBe(false);
    view.rerender(surface(true));
    await waitFor(() => expect(details.open).toBe(true));
  });
});
