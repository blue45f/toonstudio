import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { StudioPanelLoading, StudioRouteLoading } from "../StudioLazySurfaceFallback";

describe("StudioLazySurfaceFallback", () => {
  it("announces inline loading while keeping its skeleton decorative and stable", () => {
    const html = renderToStaticMarkup(<StudioPanelLoading label="색상 패널을 여는 중..." />);

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('data-studio-lazy-surface="inline"');
    expect(html).toContain("min-h-20");
    expect(html).toContain("색상 패널을 여는 중...");
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("animate-spin");
  });

  it("renders a responsive editor-shell skeleton instead of a blocking spinner", () => {
    const html = renderToStaticMarkup(<StudioRouteLoading label="게시 스튜디오를 여는 중..." />);

    expect(html).toContain('data-studio-lazy-surface="route"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("grid-cols-[3.5rem_minmax(0,1fr)]");
    expect(html).toContain("lg:grid-cols-[3.5rem_minmax(0,1fr)_16rem]");
    expect(html).toContain("게시 스튜디오를 여는 중...");
    expect(html).not.toContain("animate-spin");
    expect(html).not.toContain("svg");
  });

  it("그리기 편집기는 간단히 배치와 같은 자리의 뼈대로 연다(위 두 줄·레일 7칸·오른쪽 패널 없음, 폰은 위 한 줄과 아래 독)", () => {
    const html = renderToStaticMarkup(<StudioRouteLoading shape="drawing" label="Studio 편집기를 여는 중..." />);

    expect(html).toContain('data-studio-lazy-surface="route"');
    expect(html).toContain('data-studio-lazy-shape="drawing"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Studio 편집기를 여는 중...");
    // 폰: 44px 한 줄 + 캔버스 + 56px 독, 데스크톱: 88px 두 줄 + 48px 레일.
    expect(html).toContain("grid-rows-[2.75rem_1fr_3.5rem]");
    expect(html).toContain("md:grid-rows-[5.5rem_1fr]");
    expect(html).toContain("md:grid-cols-[3rem_minmax(0,1fr)]");
    expect(html.match(/size-11 shrink-0 rounded-lg bg-raised/gu)).toHaveLength(7);
    // 간단히 배치에는 쉬는 상태의 오른쪽 패널이 없다. 반짝임·회전도 없다.
    expect(html).not.toContain("16rem");
    expect(html).not.toContain("skeleton");
    expect(html).not.toContain("animate-");
    expect(html).not.toContain("svg");
  });
});
