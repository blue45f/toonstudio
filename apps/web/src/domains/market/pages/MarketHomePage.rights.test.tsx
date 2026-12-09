// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCommerceConfig } from "../hooks/use-commerce-config";
import { useMarketResources, type MarketResourcesPage } from "../hooks/use-market-resources";
import { MARKET_BEGINNER_GOAL_STORAGE_KEY } from "../models/market-beginner-starter";
import { MarketHomePage } from "./MarketHomePage";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("../hooks/use-market-resources", () => ({ useMarketResources: vi.fn() }));
vi.mock("../hooks/use-commerce-config", () => ({ useCommerceConfig: vi.fn() }));
vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({ record }: { record: CreatorMarketplaceResourceRecord }) => (
    <div data-testid={`resource-${record.id}`} />
  ),
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

const useResources = vi.mocked(useMarketResources);
const useCommerce = vi.mocked(useCommerceConfig);

function resource(
  id: string,
  kind: CreatorMarketplaceResourceRecord["kind"],
  license: CreatorMarketplaceResourceRecord["license"],
  containsAi: boolean,
  tags: string[] = [],
): CreatorMarketplaceResourceRecord {
  return {
    id,
    schemaVersion: 1,
    packageId: `original/${kind}/${id}`,
    name: `소재 ${id}`,
    description: "권리 필터 회귀 검증용 소재",
    kind,
    resourceVersion: "1.0.0",
    minimumStudioVersion: "0.1.0",
    tags,
    license,
    attributionText: "테스트 공방",
    containsAi,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d", "webgl2"] },
    entries: [{
      id: `${kind}/main`,
      kind,
      name: `소재 ${id}`,
      delivery: {
        mode: "builtin-ref",
        runtimeRef: `builtin/${id}`,
        byteSize: 0,
        sha256: "a".repeat(64),
      },
    }],
    manifestHash: "b".repeat(64),
    manifestByteSize: 512,
    publisher: { id: "rights-publisher", name: "테스트 공방", avatar: null },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    isOwner: false,
    access: "free",
  };
}

const resources = [
  resource("cc0-bg", "3d-asset", "cc0-1.0", false),
  resource("by-brush", "brush", "cc-by-4.0", true),
  resource("nc-brush", "brush", "cc-by-nc-4.0", false, ["무료"]),
  resource("standard-bg", "3d-asset", "toonstudio-standard", true),
  resource("legacy-brush", "brush", "toonspectrum-standard", false),
];
const allIds = resources.map((item) => item.id);

function marketPage(items = resources): MarketResourcesPage {
  return {
    items,
    loading: false,
    loadingMore: false,
    error: null,
    loadMoreError: null,
    hasMore: false,
    stale: false,
    staleSavedAt: null,
    loadMore: vi.fn(),
    reload: vi.fn(),
  };
}

function HistoryControls() {
  const navigate = useNavigate();
  const location = useLocation();
  return <>
    <button type="button" onClick={() => navigate(-1)}>이전 필터 주소</button>
    <button type="button" onClick={() => navigate(1)}>다음 필터 주소</button>
    <output aria-label="필터 검증 주소">{location.search}{location.hash}</output>
  </>;
}

function renderMarket(entries = ["/market?section=buy"]) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={0}>
      <HistoryControls />
      <MarketHomePage />
    </MemoryRouter>,
  );
}

function termsSelect() {
  return screen.getByRole<HTMLSelectElement>("combobox", { name: "이용 조건" });
}

function presetButton(name: string) {
  return within(screen.getByRole("group", { name: "소재 프리셋 선택" }))
    .getByRole("button", { name });
}

function expectItems(ids: readonly string[]) {
  expect(screen.queryAllByTestId(/^resource-/u).map((item) => item.dataset.testid))
    .toEqual(ids.map((id) => `resource-${id}`));
}

function chooseGoal(name: string) {
  const starter = screen.getByTestId("market-beginner-starter-bar");
  const details = starter.querySelector("details");
  if (!details) throw new Error("작업 목표 선택 영역이 없습니다.");
  details.open = true;
  fireEvent(details, new Event("toggle"));
  fireEvent.click(within(starter).getByRole("button", { name }));
  return starter;
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  useResources.mockReturnValue(marketPage());
  useCommerce.mockReturnValue({ config: null, loading: false, isPaidMode: false });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe("마켓 권리 선택과 실제 목록", () => {
  it("이름이 연결된 단일 선택에서 전체와 네 권리 조건을 제공한다", () => {
    renderMarket();
    const terms = termsSelect();
    expect(terms.multiple).toBe(false);
    expect(terms.value).toBe("all");
    expect(within(terms).getAllByRole<HTMLOptionElement>("option")
      .map((option) => [option.value, option.textContent])).toEqual([
      ["all", "전체"],
      ["free-cc0", "무료·CC0"],
      ["commercial", "상업 허용"],
      ["no-ai", "No-AI"],
      ["team-ready", "팀 공유"],
    ]);
    expectItems(allIds);
  });

  it.each([
    ["free-cc0", ["cc0-bg", "by-brush"]],
    ["commercial", ["cc0-bg", "by-brush", "standard-bg", "legacy-brush"]],
    ["no-ai", ["cc0-bg", "nc-brush", "legacy-brush"]],
    ["team-ready", ["cc0-bg", "by-brush"]],
  ] as const)("%s 선택은 일치하는 소재만 표시하고 전체로 되돌릴 수 있다", (value, ids) => {
    renderMarket();
    const terms = termsSelect();
    fireEvent.change(terms, { target: { value } });
    expect(terms.value).toBe(value);
    expect(within(terms).getAllByRole("option", { selected: true })).toHaveLength(1);
    expectItems(ids);
    expect(screen.getByLabelText("필터 검증 주소").textContent).toBe("?section=buy");

    fireEvent.change(terms, { target: { value: "all" } });
    expectItems(allIds);
  });

  it.each([
    [false, ["cc0-bg", "by-brush", "tagged-standard"]],
    [true, ["cc0-bg", "by-brush"]],
  ] as const)("유료 모드 %s에서 무료 태그의 적용 범위와 비상업 라이선스 제외를 지킨다", (isPaidMode, ids) => {
    useCommerce.mockReturnValue({ config: null, loading: false, isPaidMode });
    useResources.mockReturnValue(marketPage([
      ...resources,
      resource("tagged-standard", "brush", "toonstudio-standard", false, ["  FrEe  "]),
      resource("free-prefix", "brush", "toonstudio-standard", false, ["freebie"]),
    ]));
    renderMarket();
    fireEvent.change(termsSelect(), { target: { value: "free-cc0" } });
    expectItems(ids);
  });

  it("소재 프리셋과 권리 조건을 교집합으로 적용하고 한쪽 변경으로 다른 쪽을 지우지 않는다", () => {
    renderMarket();
    const terms = termsSelect();
    fireEvent.change(terms, { target: { value: "commercial" } });
    fireEvent.click(presetButton("2D 펜 · 브러시 · 선화"));
    expectItems(["by-brush", "legacy-brush"]);
    expect(terms.value).toBe("commercial");

    fireEvent.change(terms, { target: { value: "no-ai" } });
    expectItems(["nc-brush", "legacy-brush"]);
    expect(presetButton("2D 펜 · 브러시 · 선화").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(presetButton("3D 웹툰 배경 · 스테이지"));
    expectItems(["cc0-bg"]);
    expect(terms.value).toBe("no-ai");
    fireEvent.change(terms, { target: { value: "all" } });
    expectItems(["cc0-bg", "standard-bg"]);
  });
});

describe("작업 목표와 권리 필터의 전환", () => {
  it("목표 선택은 두 조건을 적용하고 수동 권리 변경은 목표 표시만 해제한다", () => {
    renderMarket();
    const starter = chooseGoal("선화·채색 브러시 찾기");
    expect(starter.getAttribute("data-active")).toBe("true");
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBe("brush-line");
    expectItems(["by-brush", "nc-brush", "legacy-brush"]);

    fireEvent.change(termsSelect(), { target: { value: "no-ai" } });
    expect(starter.getAttribute("data-active")).toBe("false");
    expect(screen.queryByTestId("market-beginner-starter-guide")).toBeNull();
    expect(presetButton("2D 펜 · 브러시 · 선화").getAttribute("aria-pressed")).toBe("true");
    expectItems(["nc-brush", "legacy-brush"]);
  });

  it("목표 선택 뒤 수동 프리셋 변경은 현재 권리를 유지하고 선택 해제는 두 조건과 저장 목표를 지운다", () => {
    renderMarket();
    const starter = chooseGoal("무료·상업용 안심 소재");
    expect(termsSelect().value).toBe("free-cc0");
    expectItems(["cc0-bg", "by-brush"]);
    fireEvent.click(presetButton("2D 펜 · 브러시 · 선화"));
    expect(starter.getAttribute("data-active")).toBe("false");
    expect(termsSelect().value).toBe("free-cc0");
    expectItems(["by-brush"]);

    chooseGoal("무료·상업용 안심 소재");
    fireEvent.click(within(starter).getByRole("button", { name: "선택 해제" }));
    expect(termsSelect().value).toBe("all");
    expect(presetButton("전체 창작 소재").getAttribute("aria-pressed")).toBe("true");
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBeNull();
    expectItems(allIds);
  });

  it("결과가 없는 복합 필터를 초기화하면 전체 목록과 프리셋 초점을 복원한다", () => {
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, "safe-free");
    renderMarket(["/market?section=buy&preset=char-pose-3d&rights=team-ready"]);
    expectItems([]);
    expect(screen.getByText("선택한 유형의 최근 소재가 없어요")).toBeTruthy();
    expect(screen.getByTestId("market-home-export-csv")).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "최근 소재 전체 보기" }));
    expect(termsSelect().value).toBe("all");
    expectItems(allIds);
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBeNull();
    expect(document.activeElement).toBe(presetButton("전체 창작 소재"));
    expect(screen.getByTestId("market-home-export-csv")).toHaveProperty("disabled", false);
  });
});

describe("필터 주소와 저장 목표의 우선순위", () => {
  it.each([
    ["safe-free", "전체 창작 소재", "free-cc0", ["cc0-bg", "by-brush"]],
    ["brush-line", "2D 펜 · 브러시 · 선화", "all", ["by-brush", "nc-brush", "legacy-brush"]],
  ] as const)("필터 주소가 없을 때만 저장된 목표 %s의 프리셋과 권리를 함께 적용한다", (goal, preset, rights, ids) => {
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, goal);
    renderMarket(["/market?section=buy&context=kept#materials"]);
    expect(termsSelect().value).toBe(rights);
    expect(presetButton(preset).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("market-beginner-starter-bar").getAttribute("data-active")).toBe("true");
    expectItems(ids);
  });

  it.each([
    ["brush-line", "rights=no-ai", "전체 창작 소재", "no-ai", ["cc0-bg", "nc-brush", "legacy-brush"]],
    ["safe-free", "preset=bg-3d", "3D 웹툰 배경 · 스테이지", "all", ["cc0-bg", "standard-bg"]],
    ["safe-free", "rights=invalid", "전체 창작 소재", "all", allIds],
    ["brush-line", "preset=invalid", "전체 창작 소재", "all", allIds],
    ["safe-free", "rights=", "전체 창작 소재", "all", allIds],
    ["brush-line", "preset=", "전체 창작 소재", "all", allIds],
    ["safe-free", "preset=bg-3d&rights=invalid", "3D 웹툰 배경 · 스테이지", "all", ["cc0-bg", "standard-bg"]],
    ["brush-line", "preset=invalid&rights=no-ai", "전체 창작 소재", "no-ai", ["cc0-bg", "nc-brush", "legacy-brush"]],
    ["brush-line", "preset=all&rights=all", "전체 창작 소재", "all", allIds],
  ] as const)("저장 목표 %s보다 주소 %s를 우선하고 빠진 조건은 전체로 해석한다", (goal, query, preset, rights, ids) => {
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, goal);
    renderMarket([`/market?section=buy&${query}`]);
    expect(termsSelect().value).toBe(rights);
    expect(presetButton(preset).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("market-beginner-starter-bar").getAttribute("data-active")).toBe("false");
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBe(goal);
    expectItems(ids);
  });

  it("알 수 없는 저장 목표는 전체 목록으로 복구한다", () => {
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, "unknown-goal");
    renderMarket();
    expect(termsSelect().value).toBe("all");
    expect(screen.getByTestId("market-beginner-starter-bar").getAttribute("data-active")).toBe("false");
    expectItems(allIds);
  });

  it("같은 페이지의 앞뒤 이동으로 필터 주소가 달라지면 두 조건과 결과를 함께 복원한다", () => {
    renderMarket([
      "/market?section=buy&preset=bg-3d&rights=commercial",
      "/market?section=buy&preset=brush-2d&rights=no-ai",
    ]);
    expectItems(["cc0-bg", "standard-bg"]);
    fireEvent.click(screen.getByRole("button", { name: "다음 필터 주소" }));
    expect(termsSelect().value).toBe("no-ai");
    expect(presetButton("2D 펜 · 브러시 · 선화").getAttribute("aria-pressed")).toBe("true");
    expectItems(["nc-brush", "legacy-brush"]);
    fireEvent.click(screen.getByRole("button", { name: "이전 필터 주소" }));
    expect(termsSelect().value).toBe("commercial");
    expect(presetButton("3D 웹툰 배경 · 스테이지").getAttribute("aria-pressed")).toBe("true");
    expectItems(["cc0-bg", "standard-bg"]);
  });

  it("권리 주소가 그대로인 다른 쿼리·해시 변경은 수동 선택을 덮어쓰지 않는다", () => {
    renderMarket([
      "/market?section=buy&rights=no-ai#start",
      "/market?section=buy&rights=no-ai&context=kept#materials",
    ]);
    fireEvent.change(termsSelect(), { target: { value: "commercial" } });
    fireEvent.click(presetButton("2D 펜 · 브러시 · 선화"));
    fireEvent.click(screen.getByRole("button", { name: "다음 필터 주소" }));
    expect(screen.getByLabelText("필터 검증 주소").textContent)
      .toBe("?section=buy&rights=no-ai&context=kept#materials");
    expect(termsSelect().value).toBe("commercial");
    expect(presetButton("2D 펜 · 브러시 · 선화").getAttribute("aria-pressed")).toBe("true");
    expectItems(["by-brush", "legacy-brush"]);
    fireEvent.click(screen.getByRole("button", { name: "이전 필터 주소" }));
    expect(termsSelect().value).toBe("commercial");
    expectItems(["by-brush", "legacy-brush"]);
  });
});
