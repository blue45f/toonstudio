// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

import { useI18n } from "@/shared/lib/i18n";

import { MaterialAtlasPage } from "./MaterialAtlasPage";
import snapshot from "./material-atlas/catalog.json";

vi.mock("./ResourceLayout", () => ({ ResourceLayout: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
// 제품에 등록된 ko/en 문구를 검사하며 외부 기계 번역 transport는 실행하지 않는다.
vi.mock("@/shared/lib/i18n-runtime-translation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n-runtime-translation")>();
  return { ...actual, loadRuntimeTranslationBundle: vi.fn(async () => undefined) };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useI18n.setState({ lang: "ko" }); });
function open(search = "") { return render(<MemoryRouter initialEntries={[`/research/materials${search}`]}><MaterialAtlasPage /></MemoryRouter>); }

describe("material atlas independent browser workflow", () => {
  it("starts without provider requests, thumbnails or an enabled export", () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher); open();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("무료 소재"); expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect((screen.getByRole("button", { name: "보드 JSON 내보내기" }) as HTMLButtonElement).disabled).toBe(true); expect(fetcher).not.toHaveBeenCalled();
  });
  it("filters Korean search locally, including an honest empty state", () => {
    open(); fireEvent.change(screen.getByLabelText("검색어"), { target: { value: "벽돌" } });
    expect(screen.getAllByRole("button", { name: /소재 담기/ }).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("검색어"), { target: { value: "nonexistentabcdef" } });
    expect(screen.queryAllByRole("button", { name: /소재 담기/ })).toHaveLength(0); expect(screen.getByText(/조건에 맞는 소재가 없어요/)).toBeTruthy();
  });
  it("changes provider and kind without a backend", () => {
    open();
    const providerGroup = screen.getByRole("group", { name: "제공처" });
    fireEvent.click(within(providerGroup).getByRole("button", { name: /ambientCG/ }));
    expect(screen.getAllByRole("button", { name: /소재 담기/ }).length).toBeGreaterThan(0);
    const kindGroup = screen.getByRole("group", { name: "소재 종류" });
    fireEvent.click(within(kindGroup).getByRole("button", { name: /소품/ }));
    expect(screen.queryAllByRole("button", { name: /소재 담기/ })).toHaveLength(0);
  });
  it("opens a scene study and clears its filter", () => {
    open(); const guide = screen.getByRole("button", { name: /골목 배경의 세 가지 질감/ }); fireEvent.click(guide);
    expect(guide.getAttribute("aria-pressed")).toBe("true"); fireEvent.click(screen.getByRole("button", { name: "가이드 필터 해제" })); expect(guide.getAttribute("aria-pressed")).toBe("false");
  });
  it("preserves selection across filters and supports removal", () => {
    open(); fireEvent.click(screen.getAllByRole("button", { name: /소재 담기/ })[0]);
    expect((screen.getByRole("button", { name: "보드 JSON 내보내기" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("검색어"), { target: { value: "nonexistentabcdef" } });
    const board = document.querySelector("#material-board") as HTMLElement;
    expect(within(board).getAllByRole("button", { name: /목록에서 해제/ })).toHaveLength(1); fireEvent.click(within(board).getByRole("button", { name: /목록에서 해제/ }));
    expect((screen.getByRole("button", { name: "보드 JSON 내보내기" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("restores only known bounded selection from a share URL", () => {
    const ids = snapshot.assets.slice(0, 14).map((asset) => asset.id); open(`?items=${encodeURIComponent([...ids, "evil:asset"].join(","))}`);
    expect(screen.getAllByRole("button", { name: /목록에서 해제/ })).toHaveLength(12);
  });
  it("creates a manual-copy fallback without leaking private notes", async () => {
    open(`?items=${encodeURIComponent(snapshot.assets[0].id)}`);
    fireEvent.change(screen.getByLabelText("내 제작 메모"), { target: { value: "PRIVATE-NOTE-SECRET" } }); fireEvent.click(screen.getByRole("button", { name: "소재 링크 복사" }));
    const link = await screen.findByLabelText("메모를 제외한 소재 공유 링크"); expect((link as HTMLInputElement).value).toContain("items="); expect((link as HTMLInputElement).value).not.toContain("PRIVATE-NOTE-SECRET");
  });
  it("loads previews only after explicit opt-in", () => {
    open(); const previews = screen.getByRole("button", { name: "그림 보기" }); expect(previews.getAttribute("aria-pressed")).toBe("false"); expect(previews.closest("details")).toBeNull(); fireEvent.click(previews); expect(previews.getAttribute("aria-pressed")).toBe("true"); expect(screen.getAllByRole("img").length).toBeGreaterThan(0);
    for (const image of screen.getAllByRole("img")) expect(image.getAttribute("referrerpolicy")).toBe("no-referrer");
    fireEvent.click(previews); expect(screen.queryAllByRole("img")).toHaveLength(0);
  });
  it("shows the material banner with real counts", () => {
    open();
    expect(screen.getByRole("heading", { name: "CC0 배경·소품 찾기" })).toBeTruthy();
    const banner = screen.getByTestId("material-advantage-banner");
    expect(banner.textContent).toMatch(/공개 자료 [\d,]+개\(제공처 \d+곳\)/u);
    // 개수·제공처는 배너 한 곳에서만 말하고, 아래 확인 시점 면은 영어 머리표 없이 평평하다.
    const snapshotPanel = screen.getByRole("heading", { name: "확인 시점의 선별 목록" }).closest("section")!;
    expect(snapshotPanel.textContent).not.toMatch(/제공처 \d+곳/u);
    expect(screen.queryByText(/OPEN MATERIALS/u)).toBeNull();
    expect(snapshotPanel.className).not.toMatch(/gradient/u);
  });
  it("shows trending carousel and filters on select", () => {
    open();
    const carousel = screen.getByRole("list", { name: /트렌딩 소재 목록/ });
    const first = within(carousel).getAllByRole("listitem")[0];
    const selectedTitle = snapshot.assets[0].title;
    const firstButton = within(first).getByRole("button", {
      name: (name) => name.startsWith(selectedTitle),
    });
    fireEvent.click(firstButton);
    expect((screen.getByLabelText("검색어") as HTMLInputElement).value).toBe(selectedTitle);
    expect(screen.getAllByRole("button", { name: /소재 담기/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: (name) => name.startsWith(`${selectedTitle}. 소재 담기`) })).toBeTruthy();
  });
  it("suggests keywords on empty results", () => {
    open();
    fireEvent.change(screen.getByLabelText("검색어"), { target: { value: "nonexistentabcdef" } });
    expect(screen.getByText(/조건에 맞는 소재가 없어요/)).toBeTruthy();
    expect(screen.getByLabelText("추천 검색어")).toBeTruthy();
  });
  it("sends a material to the studio via session storage", () => {
    window.sessionStorage.clear();
    open();
    // 먼저 소재를 담고, 담은 목록에서 스튜디오로 보낸다.
    fireEvent.click(screen.getAllByRole("button", { name: /소재 담기/ })[0]);
    fireEvent.click(screen.getByRole("link", { name: /스튜디오로 보내기$/u }));
    const stored = window.sessionStorage.getItem("toonstudio.material-drop.v1");
    expect(stored).toBeTruthy();
    expect((JSON.parse(stored as string) as { schema: string }).schema).toBe("toonstudio.material-drop.v1");
    const statuses = screen.getAllByRole("status");
    expect(statuses.some((node) => node.textContent?.includes("스튜디오로 보냈어요"))).toBe(true);
  });
  it("shows a first-visit guide once", () => {
    window.localStorage.clear();
    open();
    expect(screen.getByRole("note", { name: /첫 방문 안내/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "안내 닫기" }));
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("renders the PBR-to-toon shader & tile scale workbench and toggles states", () => {
    useI18n.setState({ lang: "ko" });
    open();

    const bar = screen.getByTestId("material-atlas-pbr-toon-bar");
    expect(bar.textContent).toContain("Poly Haven · ambientCG · CC0 PBR");
    expect(bar.textContent).not.toMatch(/Quixel|Clip Studio|\bREA\b/iu);

    const passCel = screen.getByTestId("material-pass-cel-step-2tone");
    const passLt = screen.getByTestId("material-pass-hatching-screentone-lt");
    const passWet = screen.getByTestId("material-pass-pbr-wet-specular");

    expect(passCel.getAttribute("aria-pressed")).toBe("true");
    expect(passLt.getAttribute("aria-pressed")).toBe("false");
    expect(passWet.getAttribute("aria-pressed")).toBe("false");

    const scale1k = screen.getByTestId("material-scale-1k-mobile-fast");
    const scale2k = screen.getByTestId("material-scale-2k-webtoon-standard");
    const scale4k = screen.getByTestId("material-scale-4k-print-master");

    expect(scale1k.getAttribute("aria-pressed")).toBe("true");
    expect(scale2k.getAttribute("aria-pressed")).toBe("false");
    expect(scale4k.getAttribute("aria-pressed")).toBe("false");

    const status = screen.getByTestId("material-atlas-status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toContain("2단 셀 음영 툰 패스");
    expect(status.textContent).toContain("1K 모바일 경량 타일");

    fireEvent.click(passLt);
    expect(passLt.getAttribute("aria-pressed")).toBe("true");
    expect(passCel.getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("선화·스크린톤 LT 추출");

    fireEvent.click(scale2k);
    expect(scale2k.getAttribute("aria-pressed")).toBe("true");
    expect(scale1k.getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("2K 웹툰 원고 표준");

    fireEvent.click(passWet);
    fireEvent.click(scale4k);
    expect(passWet.getAttribute("aria-pressed")).toBe("true");
    expect(scale4k.getAttribute("aria-pressed")).toBe("true");
    expect(status.textContent).toContain("젖은 노면 PBR 하이라이트");
    expect(status.textContent).toContain("4K 단행본 인쇄 마스터");
  });

  it("keeps the PBR-to-toon workbench 100% pure English in en locale", () => {
    useI18n.setState({ lang: "en" });
    open();

    const bar = screen.getByTestId("material-atlas-pbr-toon-bar");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);

    fireEvent.click(screen.getByTestId("material-pass-pbr-wet-specular"));
    fireEvent.click(screen.getByTestId("material-scale-4k-print-master"));
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("material-atlas-status").textContent).toContain("PBR Wet Specular Pass");
    expect(screen.getByTestId("material-atlas-status").textContent).toContain("4K Print Master");
  });

  it("supports Choseong/negative queries, sort mode selection, picked-only toggle, and step-by-step relaxation", () => {
    open();
    const firstPickBtn = screen.getAllByRole("button", { name: /소재 담기/ })[0]!;
    fireEvent.click(firstPickBtn);

    const pickedToggle = screen.getByRole("button", { name: /담은 소재만 보기/ });
    expect(pickedToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pickedToggle);
    expect(pickedToggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { name: /담은 소재 해제/ })).toHaveLength(1);

    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: "그림 보기", pressed: false })).toHaveLength(1);
    const sortSelect = screen.getByLabelText("정렬 기준") as HTMLSelectElement;
    fireEvent.change(sortSelect, { target: { value: "title-asc" } });
    expect(sortSelect.value).toBe("title-asc");

    fireEvent.change(screen.getByLabelText("검색어"), { target: { value: "nonexistentxyz" } });
    const relaxGroup = screen.getByLabelText("필터 단계별 해제");
    fireEvent.click(within(relaxGroup).getByRole("button", { name: "담은 소재 필터 해제" }));
    expect(screen.getByRole("button", { name: /담은 소재만 보기/ }).getAttribute("aria-pressed")).toBe("false");
  });
});
