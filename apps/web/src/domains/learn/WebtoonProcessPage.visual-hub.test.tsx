// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { WebtoonProcessPage } from "./WebtoonProcessPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("./WebtoonProcessToolchain", () => ({ WebtoonProcessToolchain: () => <div data-testid="mock-toolchain" /> }));

const HANGUL = /[가-힣]/u;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("WebtoonProcessPage visual hub", () => {
  it.each(["lifecycle", "episode", "rolling", "onboarding"] as const)(
    "renders zero nested details on ?view=%s",
    (view) => {
      const { container } = render(
        <MemoryRouter initialEntries={[`/learn/process?view=${view}`]}>
          <WebtoonProcessPage />
        </MemoryRouter>,
      );

      expect(container.querySelectorAll("details details")).toHaveLength(0);
    },
  );

  it("provides three journey cards, quick search jump, and image error fallback", () => {
    render(
      <MemoryRouter initialEntries={["/learn/process"]}>
        <WebtoonProcessPage />
      </MemoryRouter>,
    );

    const hub = screen.getByRole("region", { name: "세 가지 여정으로 바로 이동" });
    expect(within(hub).getByRole("button", { name: /만들기/u })).toBeTruthy();
    expect(within(hub).getByRole("button", { name: /보기/u })).toBeTruthy();
    expect(within(hub).getByRole("button", { name: /함께하기/u })).toBeTruthy();

    const search = screen.getByRole("searchbox", { name: "공정 단계·게이트 찾기" });
    fireEvent.change(search, { target: { value: "G4" } });
    const match = within(hub).getByRole("button", { name: /G4/u });
    fireEvent.click(match);
    expect(screen.getByRole("heading", { name: "여러 회차 함께 굴리기" })).toBeTruthy();
    expect((search as HTMLInputElement).value).toBe("");

    const firstImg = hub.querySelector("img");
    expect(firstImg?.getAttribute("width")).toBeTruthy();
    expect(firstImg?.getAttribute("height")).toBeTruthy();
    expect(firstImg?.className).toContain("object-cover");
    if (firstImg) fireEvent.error(firstImg);
    expect(hub.querySelectorAll("img")).toHaveLength(2);
  });

  it("renders zero Hangul inside the hub and quick search in English mode", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter initialEntries={["/learn/process"]}>
        <WebtoonProcessPage />
      </MemoryRouter>,
    );

    const hub = screen.getByRole("region", { name: "Jump in through three journeys" });
    const attrs = [...hub.querySelectorAll("img, input, button, div")]
      .flatMap((el) => [el.getAttribute("alt"), el.getAttribute("aria-label"), el.getAttribute("placeholder")])
      .filter((value): value is string => Boolean(value));
    expect(HANGUL.test(`${hub.textContent ?? ""} ${attrs.join(" ")}`)).toBe(false);
  });
});
