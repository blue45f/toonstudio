// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CreateStartGrandAtelierSection } from "../CreateStartGrandAtelierSection";
import { BeginnerInstantComicWizard } from "./BeginnerInstantComicWizard";

const WIZARD_DIR = resolve(__dirname);
const WIZARD_TSX_PATH = resolve(WIZARD_DIR, "BeginnerInstantComicWizard.tsx");
const WIZARD_CSS_PATH = resolve(WIZARD_DIR, "beginner-instant-wizard.css");

function renderWizard() {
  return render(
    <MemoryRouter initialEntries={["/create"]}>
      <BeginnerInstantComicWizard />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
});

describe("BeginnerInstantComicWizard (4컷 만화 시작 도우미)", () => {
  it("기본 진입 시 일상 분위기와 4컷 예시 대사를 보이고, 4컷 규격 생성 화면으로 제목만 넘긴다", () => {
    renderWizard();

    const wizard = screen.getByTestId("beginner-instant-comic-wizard");
    expect(wizard.getAttribute("data-mood")).toBe("daily");
    expect(screen.getByTestId("biw-mood-daily").getAttribute("aria-pressed")).toBe("true");
    for (const id of ["romance", "comedy", "fantasy"]) {
      expect(screen.getByTestId(`biw-mood-${id}`).getAttribute("aria-pressed")).toBe("false");
    }

    const board = screen.getByTestId("biw-preview-board");
    for (const beat of ["도입", "전개", "반전", "여운"]) expect(within(board).getByText(beat)).toBeTruthy();
    expect(within(board).getByText("오늘만큼은 여유롭게 출근해야지!")).toBeTruthy();

    const cta = screen.getByRole("link", { name: "4컷 작품 만들기" });
    const url = new URL(cta.getAttribute("href") ?? "", "http://localhost");
    expect(url.pathname).toBe("/studio/new");
    expect([...url.searchParams.keys()].sort()).toEqual(["lane", "preset", "title"]);
    expect(url.searchParams.get("lane")).toBe("blank");
    expect(url.searchParams.get("preset")).toBe("instatoon-square");
    expect(url.searchParams.get("title")).toBe("월요일 카페 첫 모금");
  });

  it("생성 화면이 받지 않는 보정·3D 포즈·팔레트 스위치나 근거 없는 수치를 보이지 않는다", () => {
    const { container } = renderWizard();
    expect(container.querySelector("[role=\"switch\"]")).toBeNull();
    expect(container.textContent).not.toMatch(/STEP|30초|70%|3번|3D|팔레트|자동/u);
    // 예시 대사는 읽기만 한다 — 새 작품에 들어가지 않는 값을 고치게 하지 않는다.
    expect(container.querySelectorAll("input")).toHaveLength(1);
    expect(screen.getByText(/예시는 참고용이고, 제목만 새 작품 이름으로 들어가요/u)).toBeTruthy();
  });

  it("분위기를 바꾸면 예시 대사와 제목이 바뀌고, 다른 예시 보기로 같은 분위기의 두 번째 예시가 나온다", () => {
    renderWizard();
    const titleInput = screen.getByLabelText("제목") as HTMLInputElement;

    fireEvent.click(screen.getByTestId("biw-mood-romance"));
    expect(screen.getByTestId("biw-mood-romance").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("beginner-instant-comic-wizard").getAttribute("data-mood")).toBe("romance");
    expect(titleInput.value).toBe("갑작스런 소나기와 우산");

    fireEvent.click(screen.getByTestId("biw-cycle-template"));
    expect(titleInput.value).toBe("도서관 책상 위 쪽지");
    expect(within(screen.getByTestId("biw-preview-board")).getByText(/도서관|창가/u)).toBeTruthy();
  });

  it("고친 제목이 링크로 넘어가고, 분위기를 바꾸면 그 분위기의 기본 제목으로 돌아간다", () => {
    renderWizard();
    const titleInput = screen.getByLabelText("제목") as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "우리 동네 강아지 일기" } });
    const url = new URL(screen.getByTestId("biw-launch-cta").getAttribute("href") ?? "", "http://localhost");
    expect(url.searchParams.get("title")).toBe("우리 동네 강아지 일기");

    fireEvent.click(screen.getByTestId("biw-mood-comedy"));
    expect(titleInput.value).toBe("다이어트 첫날의 결심");
  });

  it("영어 로케일에서 모든 분위기의 화면·입력값·링크에 한글이 0건이다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderWizard();

    for (const moodId of ["daily", "romance", "comedy", "fantasy"] as const) {
      fireEvent.click(screen.getByTestId(`biw-mood-${moodId}`));
      fireEvent.click(screen.getByTestId("biw-cycle-template"));
      expect(container.textContent).not.toMatch(/[가-힣]/u);
      for (const input of Array.from(container.querySelectorAll("input"))) {
        expect(input.value).not.toMatch(/[가-힣]/u);
      }
      const ctaHref = screen.getByTestId("biw-launch-cta").getAttribute("href") ?? "";
      expect(decodeURIComponent(ctaHref)).not.toMatch(/[가-힣]/u);
    }
  });

  it("CreateStartGrandAtelierSection 안에서 표준 프리셋 아래, 전문 도구 펼침 위에 마운트된다", () => {
    render(
      <MemoryRouter initialEntries={["/create"]}>
        <CreateStartGrandAtelierSection storyHref="/create?intent=my-story" />
      </MemoryRouter>,
    );

    const presets = screen.getByTestId("create-grand-atelier-presets");
    const wizard = screen.getByTestId("beginner-instant-comic-wizard");
    const proDisclosure = screen.getByTestId("create-pro-tools-disclosure");

    expect(presets.compareDocumentPosition(wizard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(wizard.compareDocumentPosition(proDisclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("4단계 초보자 비주얼 아이콘 4종을 지연 로딩·장식 속성으로 렌더링한다", () => {
    renderWizard();
    const rail = screen.getByTestId("biw-step-rail");
    const icons = Array.from(rail.querySelectorAll("img"));
    expect(icons.map((img) => img.getAttribute("src"))).toEqual([
      "/assets/studio/vibrant-sprites/beginner-1-story.webp",
      "/assets/studio/vibrant-sprites/beginner-2-pose.webp",
      "/assets/studio/vibrant-sprites/beginner-3-brush.webp",
      "/assets/studio/vibrant-sprites/beginner-4-publish.webp",
    ]);
    for (const img of icons) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img.getAttribute("aria-hidden")).toBe("true");
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("decoding")).toBe("async");
      expect(img.className).toContain("w-11");
      expect(img.className).toContain("h-11");
      expect(img.className).toContain("object-contain");
    }
  });

  it("소스 품질 제약(저장소 직접 접근 0 · 색 리터럴 0 · transition all 0 · 감소 모션)", () => {
    const tsxSource = readFileSync(WIZARD_TSX_PATH, "utf8");
    const cssSource = readFileSync(WIZARD_CSS_PATH, "utf8");

    expect(tsxSource.split(/\r?\n/u).length).toBeLessThanOrEqual(450);
    expect(tsxSource).not.toMatch(/\b(localStorage|sessionStorage|indexedDB)\b/u);
    for (const source of [tsxSource, cssSource]) {
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch)\s*\(/u);
    }
    expect(cssSource).toContain("prefers-reduced-motion: reduce");
    expect(cssSource).toContain("forced-colors: active");
    const transitionLines = cssSource.match(/transition\s*:[^;]+;/gu) ?? [];
    expect(transitionLines.length).toBeGreaterThan(0);
    for (const line of transitionLines) expect(line).not.toMatch(/\ball\b/u);
    // 조작 높이 44px 이상
    expect(cssSource).not.toMatch(/min-height:\s*(?:[0-3]\d|4[0-3])px/u);
  });
});
