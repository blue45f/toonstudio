// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FolderOpen } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { ActionableEmptyState } from "./ActionableEmptyState";
import { EmptyTeach } from "./library-view-empty";
import {
  ACTIONABLE_EMPTY_STATE_ART,
  ACTIONABLE_EMPTY_STATE_ART_DIMENSIONS,
} from "./actionable-empty-state-art";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../../../public");

afterEach(cleanup);

describe("빈 상태에서 다음 행동 찾기", () => {
  const props = {
    icon: FolderOpen,
    title: "아직 작품이 없어요",
    description: "새 작품을 만들거나 파일을 가져오세요.",
    primary: { href: "/create", label: "새 작품" },
    secondary: { href: "/studio/import", label: "파일 가져오기" },
  };

  it("목적 그림을 중복 낭독하지 않고 이미지가 실패해도 시작·가져오기 경로를 유지한다", () => {
    const view = render(<MemoryRouter><ActionableEmptyState {...props} art="library" /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: props.title })).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    const image = view.container.querySelector("img");
    if (!image) throw new Error("빈 상태 목적 그림이 없습니다.");
    expect(image.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-library.webp");
    expect(image.getAttribute("width")).toBe("1280");
    expect(image.getAttribute("height")).toBe("720");
    expect(image.getAttribute("alt")).toBe("");
    fireEvent.error(image);
    // 그림이 실패하면 아이콘으로 대신하고 다음 행동 경로는 그대로 둔다.
    expect(view.container.querySelector("img")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("heading", { name: props.title })).toBeTruthy();
    expect(screen.getByRole("link", { name: "새 작품" }).getAttribute("href")).toBe("/create");
    expect(screen.getByRole("link", { name: "파일 가져오기" }).getAttribute("href")).toBe("/studio/import");
  });

  it("기술 오류 화면은 그림 없이 원래 아이콘과 오류 내용을 그대로 선택할 수 있다", () => {
    const view = render(<MemoryRouter><ActionableEmptyState {...props} art="none"><p role="alert">저장소를 열지 못했어요.</p></ActionableEmptyState></MemoryRouter>);
    expect(view.container.querySelector("img")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("저장소");
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });
  it("좁은 패널에서는 compact 밀도로 줄이고 주 행동은 그대로 둔다", () => {
    const view = render(<MemoryRouter><ActionableEmptyState {...props} density="compact" /></MemoryRouter>);
    const section = view.container.querySelector('[data-slot="empty-state"]');
    expect(section?.getAttribute("data-density")).toBe("compact");
    expect(section?.className).toContain("p-4");
    expect(screen.getByRole("link", { name: "새 작품" }).className).toContain("min-h-11");
  });

  it("6개 도메인 빈 상태 그림이 서로 중복되지 않고 실제 WebP 자산과 정확한 크기로 존재한다", () => {
    const entries = Object.entries(ACTIONABLE_EMPTY_STATE_ART);
    expect(entries).toHaveLength(6);
    const paths = entries.map(([, src]) => src);
    expect(new Set(paths).size).toBe(6);
    for (const [key, src] of entries) {
      expect(src).toMatch(/^\/brand\/(?:ink-tide\/states|atelier-editorial)\/[a-z-]+\.webp$/u);
      const filePath = path.join(PUBLIC_ROOT, src.slice(1));
      expect(fs.existsSync(filePath)).toBe(true);
      const dims = ACTIONABLE_EMPTY_STATE_ART_DIMENSIONS[key as keyof typeof ACTIONABLE_EMPTY_STATE_ART_DIMENSIONS];
      expect(dims.width).toBeGreaterThan(0);
      expect(dims.height).toBeGreaterThan(0);
      if (src.startsWith("/brand/atelier-editorial/")) {
        expect(dims).toEqual({ width: 1280, height: 720 });
        expect(fs.statSync(filePath).size).toBeLessThanOrEqual(150 * 1024);
      }
    }
    expect(ACTIONABLE_EMPTY_STATE_ART.market).toBe("/brand/atelier-editorial/atelier-spot-empty-market.webp");
    expect(ACTIONABLE_EMPTY_STATE_ART.library).toBe("/brand/atelier-editorial/atelier-spot-empty-library.webp");
    expect(ACTIONABLE_EMPTY_STATE_ART.notifications).toBe("/brand/atelier-editorial/atelier-spot-empty-notifications.webp");
  });

  it("빈 서재 EmptyTeach는 창가 서재 16:9 삽화와 보이는 1줄 안내·작품 탐색하기 CTA·오류 폴백을 제공한다", () => {
    const view = render(
      <MemoryRouter>
        <EmptyTeach
          icon={FolderOpen}
          title="아직 담은 작품이 없어요"
          desc="작품 카드의 북마크로 서재를 채워 보세요."
          cta={{ label: "작품 탐색하기", href: "/explore" }}
        />
      </MemoryRouter>,
    );
    const image = view.container.querySelector("img");
    expect(image?.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-library.webp");
    expect(image?.getAttribute("width")).toBe("1280");
    expect(image?.getAttribute("height")).toBe("720");
    const desc = screen.getByText("작품 카드의 북마크로 서재를 채워 보세요.");
    expect(desc.className).not.toContain("sr-only");
    expect(screen.getByRole("link", { name: "작품 탐색하기" }).getAttribute("href")).toBe("/explore");
    if (!image) throw new Error("서재 빈 상태 그림이 없습니다.");
    fireEvent.error(image);
    expect(view.container.querySelector("img")).toBeNull();
    expect(screen.getByRole("link", { name: "작품 탐색하기" })).toBeTruthy();
  });
});
