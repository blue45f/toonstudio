// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { Compass } from "lucide-react";
import { afterEach, describe, expect, it } from "vitest";

import { SpectrumDuotoneIcon } from "./SpectrumDuotoneIcon";
import {
  resolveSpectrumDomainForNav,
  type SpectrumDomainKind,
} from "./spectrum-duotone-domain";

afterEach(() => {
  cleanup();
});

const DOMAINS: readonly SpectrumDomainKind[] = [
  "draw",
  "3d",
  "character",
  "market",
  "collab",
];

describe("SpectrumDuotoneIcon", () => {
  it("5대 도메인별 다색 듀오톤 SVG 레이어를 data-spectrum-domain과 함께 렌더링한다", () => {
    for (const domain of DOMAINS) {
      const { container, unmount } = render(
        <SpectrumDuotoneIcon domain={domain} label={`${domain} 아이콘`} />,
      );
      const root = screen.getByRole("img", { name: `${domain} 아이콘` });
      expect(root.getAttribute("data-spectrum-domain")).toBe(domain);
      expect(container.querySelector('[data-duotone-layer="wash"]')).not.toBeNull();
      expect(container.querySelector('[data-duotone-layer="secondary"]')).not.toBeNull();
      expect(container.querySelector('[data-duotone-layer="primary"]')).not.toBeNull();
      unmount();
    }
  });

  it("외부 Lucide 아이콘을 감싸도 aria-hidden 계약과 반응형 크기 속성을 유지한다", () => {
    const { container } = render(
      <SpectrumDuotoneIcon domain="market" icon={Compass} size="lg" />,
    );
    const wrapper = container.querySelector('[data-duotone-icon="market"]');
    expect(wrapper?.getAttribute("aria-hidden")).toBe("true");
    expect(wrapper?.getAttribute("data-icon-scale")).toBe("lg");
    expect(wrapper?.querySelector("svg")).not.toBeNull();
  });

  it("네비게이션 그룹·종류 식별자를 5대 스펙트럼 도메인으로 결정적으로 매핑한다", () => {
    expect(resolveSpectrumDomainForNav("bg3d")).toBe("3d");
    expect(resolveSpectrumDomainForNav("shaper")).toBe("character");
    expect(resolveSpectrumDomainForNav("discovery")).toBe("market");
    expect(resolveSpectrumDomainForNav("connect")).toBe("collab");
    expect(resolveSpectrumDomainForNav("create")).toBe("draw");
  });
});
