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

function openSheet(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  return within(screen.getByRole("dialog", { name }));
}

/** 첫 화면의 거르기는 더보기 안에 있다. 한 번 열었거나 켜진 조건이 있으면 단추가 따로 나온다. */
function openFilter() {
  if (!screen.queryByRole("button", { name: "거르기" })) {
    fireEvent.click(openSheet("더보기").getByRole("button", { name: "거르기" }));
    return screen.findByRole("dialog", { name: "거르기" }).then((sheet) => within(sheet));
  }
  return Promise.resolve(openSheet("거르기"));
}

async function choose(name: string) {
  fireEvent.click((await openFilter()).getByRole("button", { name }));
}

/** 켜진 조건은 표식으로만 남는다. 표식의 읽기 이름이 곧 현재 상태다. */
function marks() {
  const list = screen.queryByTestId("market-active-marks");
  return list ? within(list).getAllByRole("button").map((button) => button.getAttribute("aria-label")) : [];
}

function expectItems(ids: readonly string[]) {
  expect(screen.queryAllByTestId(/^resource-/u).map((item) => item.dataset.testid))
    .toEqual(ids.map((id) => `resource-${id}`));
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  useResources.mockReturnValue(marketPage());
  useCommerce.mockReturnValue({ config: null, loading: false, failed: false, isPaidMode: false });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width: 47.99rem"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("마켓 권리 선택과 실제 목록", () => {
  it("거르기 한 목록에서 전체와 네 권리 조건을 켜짐 상태와 함께 제공한다", async () => {
    renderMarket();
    const sheet = await openFilter();
    expect(["전체", "무료·CC0", "상업 허용", "No-AI", "팀 공유"]
      .map((name) => [name, sheet.getByRole("button", { name }).getAttribute("aria-pressed")])).toEqual([
      ["전체", "true"],
      ["무료·CC0", "false"],
      ["상업 허용", "false"],
      ["No-AI", "false"],
      ["팀 공유", "false"],
    ]);
    expectItems(allIds);
  });

  it.each([
    ["무료·CC0", "free-cc0", ["cc0-bg", "by-brush"]],
    ["상업 허용", "commercial", ["cc0-bg", "by-brush", "standard-bg", "legacy-brush"]],
    ["No-AI", "no-ai", ["cc0-bg", "nc-brush", "legacy-brush"]],
    ["팀 공유", "team-ready", ["cc0-bg", "by-brush"]],
  ] as const)("%s 선택은 일치하는 소재만 표시하고 URL을 동기화하며 다시 고르면 전체로 되돌린다", async (label, paramValue, ids) => {
    renderMarket();
    await choose(label);
    expect(marks()).toEqual([`${label} 해제`]);
    expectItems(ids);
    expect(screen.getByLabelText("필터 검증 주소").textContent).toBe(`?section=buy&rights=${paramValue}`);

    await choose(label);
    expect(marks()).toEqual([]);
    expectItems(allIds);
    expect(screen.getByLabelText("필터 검증 주소").textContent).toBe("?section=buy");
  });

  it.each([
    [false, ["cc0-bg", "by-brush", "tagged-standard"]],
    [true, ["cc0-bg", "by-brush"]],
  ] as const)("유료 모드 %s에서 무료 태그의 적용 범위와 비상업 라이선스 제외를 지킨다", async (isPaidMode, ids) => {
    useCommerce.mockReturnValue({ config: null, loading: false, failed: false, isPaidMode });
    useResources.mockReturnValue(marketPage([
      ...resources,
      resource("tagged-standard", "brush", "toonstudio-standard", false, ["  FrEe  "]),
      resource("free-prefix", "brush", "toonstudio-standard", false, ["freebie"]),
    ]));
    renderMarket();
    await choose("무료·CC0");
    expectItems(ids);
  });

  it("종류와 권리 조건을 교집합으로 적용하고 한쪽 변경으로 다른 쪽을 지우지 않는다", async () => {
    renderMarket();
    await choose("상업 허용");
    await choose("브러시");
    expectItems(["by-brush", "legacy-brush"]);
    expect(marks()).toEqual(["브러시 해제", "상업 허용 해제"]);

    await choose("No-AI");
    expectItems(["nc-brush", "legacy-brush"]);
    expect(marks()).toEqual(["브러시 해제", "No-AI 해제"]);

    await choose("3D 배경");
    expectItems(["cc0-bg"]);
    expect(marks()).toEqual(["3D 배경 해제", "No-AI 해제"]);
    fireEvent.click(screen.getByRole("button", { name: "No-AI 해제" }));
    expectItems(["cc0-bg", "standard-bg"]);
  });
});

describe("작업 목표와 권리 필터의 전환", () => {
  it("목표 선택은 두 조건을 적용하고 수동 권리 변경은 목표 표시만 해제한다", async () => {
    renderMarket();
    await choose("선화·채색 브러시 찾기");
    expect(marks()).toEqual(["선택 해제"]);
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBe("brush-line");
    expectItems(["by-brush", "nc-brush", "legacy-brush"]);

    await choose("No-AI");
    expect(marks()).toEqual(["브러시 해제", "No-AI 해제"]);
    expectItems(["nc-brush", "legacy-brush"]);
  });

  it("목표 선택 뒤 수동 종류 변경은 현재 권리를 유지하고 선택 해제는 두 조건과 저장 목표를 지운다", async () => {
    renderMarket();
    await choose("무료·상업용 안심 소재");
    expectItems(["cc0-bg", "by-brush"]);
    await choose("브러시");
    expect(marks()).toEqual(["브러시 해제", "무료·CC0 해제"]);
    expectItems(["by-brush"]);

    await choose("무료·상업용 안심 소재");
    fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
    expect(marks()).toEqual([]);
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBeNull();
    expectItems(allIds);
  });

  it("결과가 없는 복합 필터를 지우면 전체 목록과 제목 초점, CSV 받기를 되돌린다", () => {
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, "safe-free");
    renderMarket(["/market?section=buy&preset=char-pose-3d&rights=team-ready"]);
    expectItems([]);
    expect(screen.getByText("맞는 소재가 없어요")).toBeTruthy();
    expect(openSheet("더보기").getByRole("button", { name: "CSV 받기" })).toHaveProperty("disabled", true);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "조건 지우기" }));
    expect(marks()).toEqual([]);
    expectItems(allIds);
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(openSheet("더보기").getByRole("button", { name: "CSV 받기" })).toHaveProperty("disabled", false);
  });
});

describe("필터 주소와 저장 목표의 우선순위", () => {
  it.each([
    ["safe-free", "무료 안심", ["cc0-bg", "by-brush"]],
    ["brush-line", "펜·브러시", ["by-brush", "nc-brush", "legacy-brush"]],
  ] as const)("필터 주소가 없을 때만 저장된 목표 %s의 종류와 권리를 함께 적용한다", (goal, short, ids) => {
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, goal);
    renderMarket(["/market?section=buy&context=kept#materials"]);
    expect(marks()).toEqual(["선택 해제"]);
    expect(within(screen.getByTestId("market-active-marks")).getByRole("button").textContent).toBe(short);
    expectItems(ids);
  });

  it.each([
    ["brush-line", "rights=no-ai", ["No-AI 해제"], ["cc0-bg", "nc-brush", "legacy-brush"]],
    ["safe-free", "preset=bg-3d", ["3D 배경 해제"], ["cc0-bg", "standard-bg"]],
    ["safe-free", "rights=invalid", [], allIds],
    ["brush-line", "preset=invalid", [], allIds],
    ["safe-free", "rights=", [], allIds],
    ["brush-line", "preset=", [], allIds],
    ["safe-free", "preset=bg-3d&rights=invalid", ["3D 배경 해제"], ["cc0-bg", "standard-bg"]],
    ["brush-line", "preset=invalid&rights=no-ai", ["No-AI 해제"], ["cc0-bg", "nc-brush", "legacy-brush"]],
    ["brush-line", "preset=all&rights=all", [], allIds],
  ] as const)("저장 목표 %s보다 주소 %s를 우선하고 빠진 조건은 전체로 해석한다", (goal, query, expectedMarks, ids) => {
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, goal);
    renderMarket([`/market?section=buy&${query}`]);
    expect(marks()).toEqual(expectedMarks);
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBe(goal);
    expectItems(ids);
  });

  it("알 수 없는 저장 목표는 전체 목록으로 복구한다", () => {
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, "unknown-goal");
    renderMarket();
    expect(marks()).toEqual([]);
    expectItems(allIds);
  });

  it("같은 페이지의 앞뒤 이동으로 필터 주소가 달라지면 두 조건과 결과를 함께 복원한다", () => {
    renderMarket([
      "/market?section=buy&preset=bg-3d&rights=commercial",
      "/market?section=buy&preset=brush-2d&rights=no-ai",
    ]);
    expectItems(["cc0-bg", "standard-bg"]);
    fireEvent.click(screen.getByRole("button", { name: "다음 필터 주소" }));
    expect(marks()).toEqual(["브러시 해제", "No-AI 해제"]);
    expectItems(["nc-brush", "legacy-brush"]);
    fireEvent.click(screen.getByRole("button", { name: "이전 필터 주소" }));
    expect(marks()).toEqual(["3D 배경 해제", "상업 허용 해제"]);
    expectItems(["cc0-bg", "standard-bg"]);
  });

  it("수동 선택은 현재 히스토리 항목의 URL을 replace로 동기화하고 앞뒤 이동 시 각 항목의 필터를 복원한다", async () => {
    renderMarket([
      "/market?section=buy&rights=no-ai#start",
      "/market?section=buy&rights=no-ai&context=kept#materials",
    ]);
    await choose("상업 허용");
    await choose("브러시");
    expect(screen.getByLabelText("필터 검증 주소").textContent)
      .toBe("?section=buy&rights=commercial&preset=brush-2d#start");
    expect(marks()).toEqual(["브러시 해제", "상업 허용 해제"]);
    expectItems(["by-brush", "legacy-brush"]);

    fireEvent.click(screen.getByRole("button", { name: "다음 필터 주소" }));
    expect(screen.getByLabelText("필터 검증 주소").textContent)
      .toBe("?section=buy&rights=no-ai&context=kept#materials");
    expect(marks()).toEqual(["No-AI 해제"]);

    fireEvent.click(screen.getByRole("button", { name: "이전 필터 주소" }));
    expect(screen.getByLabelText("필터 검증 주소").textContent)
      .toBe("?section=buy&rights=commercial&preset=brush-2d#start");
    expect(marks()).toEqual(["브러시 해제", "상업 허용 해제"]);
    expectItems(["by-brush", "legacy-brush"]);
  });

  it("상단 1-클릭 상업 이용 가능만 토글은 종류 필터와 표식을 양방향 동기화하고 ?commercial=true 딥링크도 복원한다", () => {
    renderMarket(["/market?section=buy&preset=brush-2d"]);
    const toggle = screen.getByRole("button", { name: "상업 이용 가능만" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expectItems(["by-brush", "nc-brush", "legacy-brush"]);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("필터 검증 주소").textContent).toBe("?section=buy&preset=brush-2d&rights=commercial");
    expect(marks()).toEqual(["브러시 해제", "상업 허용 해제"]);
    expectItems(["by-brush", "legacy-brush"]);

    fireEvent.click(screen.getByRole("button", { name: "상업 허용 해제" }));
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expectItems(["by-brush", "nc-brush", "legacy-brush"]);

    cleanup();
    renderMarket(["/market?section=buy&commercial=true"]);
    expect(screen.getByRole("button", { name: "상업 이용 가능만" }).getAttribute("aria-pressed")).toBe("true");
    expectItems(["cc0-bg", "by-brush", "standard-bg", "legacy-brush"]);
  });
});
