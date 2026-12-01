// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CrawlerPolicyPage } from "./CrawlerPolicyPage";
import { DocumentToneSurface } from "./document-tone-surface";
import { EngineeringPageFrame } from "./technology/EngineeringStoryUi";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

/**
 * 합니다체 예외 표면 선언 (tone-policy.ts). 기술 문서는 설명 문서(explanation),
 * 약관·저작권·크롤러 정책은 법적 문서(legal)로 선언하고, 래퍼는 상자를 만들지 않는다.
 */
describe("문서 표면 말투 선언", () => {
  it("래퍼는 표면 종류와 합니다체를 data 속성으로 남기고 배치 상자를 만들지 않는다", () => {
    const { container } = render(
      <DocumentToneSurface kind="explanation">
        <p>본문</p>
      </DocumentToneSurface>,
    );
    const surface = container.firstElementChild;
    expect(surface?.getAttribute("data-surface-kind")).toBe("explanation");
    expect(surface?.getAttribute("data-tone")).toBe("formal");
    expect(surface?.className).toBe("contents");
  });

  it("기술 하위 페이지 틀은 설명 문서 표면으로 선언된다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/licenses"]}>
        <EngineeringPageFrame pageId="licenses">
          <p>본문</p>
        </EngineeringPageFrame>
      </MemoryRouter>,
    );
    const surface = container.querySelector("[data-surface-kind]");
    expect(surface?.getAttribute("data-surface-kind")).toBe("explanation");
    expect(surface?.getAttribute("data-tone")).toBe("formal");
    expect(surface?.querySelector("[data-page-container]")).not.toBeNull();
  });

  it("크롤러 정책은 법적 문서 표면으로 선언된다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/crawler-policy"]}>
        <CrawlerPolicyPage />
      </MemoryRouter>,
    );
    const surface = container.querySelector("[data-surface-kind]");
    expect(surface?.getAttribute("data-surface-kind")).toBe("legal");
    expect(surface?.getAttribute("data-tone")).toBe("formal");
  });
});
