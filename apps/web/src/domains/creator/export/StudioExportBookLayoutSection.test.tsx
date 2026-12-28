// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { createDefaultPictureBookGraph } from "../picture-book/picture-book-interactive-contract";
import { StudioExportBookLayoutSection } from "./StudioExportBookLayoutSection";
import {
  DEFAULT_STUDIO_BOOK_LAYOUT_SPEC,
  resolveBookPrintRequest,
  type StudioBookLayoutSpecState,
} from "./studio-export-book-spec";

const runtimeMock = vi.hoisted(() => ({
  acquireStudioLocalDatabase: vi.fn(),
  retryFailedStudioLocalDatabaseOpen: vi.fn(async () => true),
}));
vi.mock("../workspace/local-database-runtime", () => runtimeMock);

const PRESET_NAME = "A5 세로 제본 책 (148×210)";

function makeKvStore(): StudioAsyncKeyValueStore {
  const map = new Map<string, string>();
  return {
    async get(key) { return map.get(key) ?? null; },
    async set(key, value) { map.set(key, value); },
    async delete(key) { map.delete(key); },
  };
}

/** 패널이 상태를 소유하는 방식 그대로, 섹션이 바꾼 상태가 요청(binding)으로 어떻게 해석되는지 함께 보여 준다. */
function Harness({
  initial = DEFAULT_STUDIO_BOOK_LAYOUT_SPEC,
  sourceWorkId = "work-a",
  hotspotStore,
}: {
  readonly initial?: StudioBookLayoutSpecState;
  readonly sourceWorkId?: string | null;
  readonly hotspotStore?: StudioAsyncKeyValueStore;
}) {
  const [spec, setSpec] = useState(initial);
  return (
    <>
      <StudioExportBookLayoutSection
        bookLayoutSpec={spec}
        setBookLayoutSpec={setSpec}
        sourceWorkId={sourceWorkId}
        hotspotStore={hotspotStore}
      />
      <output data-testid="binding">{JSON.stringify(resolveBookPrintRequest(spec)?.binding ?? null)}</output>
    </>
  );
}

function boundBinding(): Record<string, unknown> | null {
  const parsed: unknown = JSON.parse(screen.getByTestId("binding").textContent ?? "null");
  return typeof parsed === "object" && parsed !== null ? Object.fromEntries(Object.entries(parsed)) : null;
}

function checkbox(name: string | RegExp): HTMLInputElement {
  const element = screen.getByRole("checkbox", { name });
  if (!(element instanceof HTMLInputElement)) throw new Error("체크 상자가 아니에요.");
  return element;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  runtimeMock.acquireStudioLocalDatabase.mockReset();
  runtimeMock.retryFailedStudioLocalDatabaseOpen.mockReset().mockResolvedValue(true);
});

describe("StudioExportBookLayoutSection — 책 구성", () => {
  it("꺼 두었을 때는 책 프리셋만 보이고 책 구성 항목은 숨겨져 있다", () => {
    render(<Harness />);
    const presets = screen.getByRole("group", { name: "책 프리셋" });
    expect(within(presets).getByRole("button", { name: PRESET_NAME }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("export-book-binding-group")).toBeNull();
    expect(screen.queryByRole("group", { name: "단행본 판형 프리셋" })).toBeNull();
    expect(boundBinding()).toBeNull();
  });

  it("A5 세로 제본 책 프리셋을 누르면 A5 판형과 여백 안에 맞춤·쪽 번호·표지가 한 번에 켜진다", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: PRESET_NAME }));

    expect(screen.getByRole("button", { name: PRESET_NAME }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "A5 (148×210)" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "300dpi" }).getAttribute("aria-pressed")).toBe("true");
    // 안전 여백 수치는 판형 프리셋 값(안전 11mm, 제본 5mm 추가)에서 온다.
    expect(checkbox("여백 안에 맞추기 (바깥 11mm · 안쪽 16mm · 위아래 11mm)").checked).toBe(true);
    expect(checkbox(/쪽 번호/).checked).toBe(true);
    expect(checkbox(/글자 표지/).checked).toBe(true);
    expect(boundBinding()).toMatchObject({ placement: "inside-safe", folio: { startAt: 1 }, cover: {} });
  });

  it("항목을 하나 끄면 프리셋 눌림이 풀리고 요청의 binding에서도 빠진다", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: PRESET_NAME }));
    fireEvent.click(checkbox(/쪽 번호/));

    expect(checkbox(/쪽 번호/).checked).toBe(false);
    expect(screen.getByRole("button", { name: PRESET_NAME }).getAttribute("aria-pressed")).toBe("false");
    expect(boundBinding()).not.toHaveProperty("folio");
    expect(boundBinding()).toMatchObject({ placement: "inside-safe" });
  });

  it("표지를 켜면 지은이 입력칸이 생기고 입력한 이름이 요청에 실린다(프리셋 눌림은 유지)", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: PRESET_NAME }));
    const author = screen.getByRole("textbox", { name: "지은이" });
    fireEvent.change(author, { target: { value: "  홍길동 " } });

    expect(boundBinding()?.cover).toEqual({ author: "홍길동" });
    expect(screen.getByRole("button", { name: PRESET_NAME }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(checkbox(/글자 표지/));
    expect(screen.queryByRole("textbox", { name: "지은이" })).toBeNull();
    expect(boundBinding()).not.toHaveProperty("cover");
  });

  it("책 구성 항목은 이름 붙은 체크 상자라서 모두 라벨로 찾을 수 있고, 한계 안내가 항상 보인다", () => {
    render(<Harness initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true }} />);
    const group = screen.getByRole("group", { name: "책 구성" });
    expect(within(group).getAllByRole("checkbox")).toHaveLength(3);
    expect(group.textContent).toContain("쪽으로 나누지 않고");
    expect(group.textContent).toContain("일러스트는 첫 페이지로 직접 넣어야 해요");
    expect(group.textContent).toContain("인쇄소 규격이 우선이에요");
  });

  it("인쇄 해상도·도련·재단선 고급 옵션을 접기 패널로 접어두고 쉬운 한국어와 44px 타깃을 유지한다", () => {
    render(<Harness initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true }} />);
    const details = screen.getByTestId("export-book-layout-advanced-details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    const summary = details.querySelector("summary");
    expect(summary?.className).toContain("min-h-11");

    expect(screen.getByText("책 재단 크기", { selector: "span" })).toBeTruthy();
    const boxes = screen.getByTestId("export-book-layout-boxes");
    expect(within(boxes).getByText("책 재단 크기")).toBeTruthy();
    expect(within(boxes).getByText("바깥 여백(도련) 포함")).toBeTruthy();

    const trimGroup = screen.getByRole("group", { name: "단행본 판형 프리셋" });
    for (const btn of within(trimGroup).getAllByRole("button")) {
      expect(btn.className).toContain("min-h-11");
    }
  });

  it("그림책 4종 판형 선택·접지선 가이드 토글·EPUB 호환 고지·핫스팟 편집기 진입을 제공한다", async () => {
    render(<Harness initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true }} hotspotStore={makeKvStore()} />);
    expect(screen.getByTestId("export-book-epub-compat-notice").textContent).toContain(
      "표준 EPUB3는 접근성 텍스트·선택적 오디오 위주이며, 탭 분기·핫스팟은 ToonStudio 웹 리더에서 동작해요.",
    );

    fireEvent.click(screen.getByTestId("export-book-layout-preset-square-210"));
    expect(screen.getByTestId("export-book-layout-preset-square-210").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("export-book-layout-preset-square-250")).toBeTruthy();
    expect(screen.getByTestId("export-book-layout-preset-landscape-297x210")).toBeTruthy();
    expect(screen.getByTestId("export-book-layout-preset-landscape-250x190")).toBeTruthy();

    fireEvent.click(screen.getByTestId("export-book-spread-guide-toggle"));
    expect(screen.getByTestId("export-book-spread-guide-preview")).toBeTruthy();

    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    expect(await screen.findByTestId("picture-book-hotspot-editor")).toBeTruthy();
  });

  it("그림책 핫스팟 편집 내용을 계정·작품·프리셋 범위의 Studio KV 저장소에 저장하고 재마운트·작품 전환 시 격리한다", async () => {
    const store = makeKvStore();
    const view = render(
      <Harness
        initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true, presetId: "square-210" }}
        sourceWorkId="work-a"
        hotspotStore={store}
      />,
    );

    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    expect(await screen.findByTestId("picture-book-hotspot-editor")).toBeTruthy();

    // 새 핫스팟을 추가하고 자막 대체 텍스트를 수정한다.
    fireEvent.click(screen.getByRole("button", { name: "핫스팟 추가" }));
    expect(screen.getByTestId("hotspot-box-hs-2")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("자막 대체 텍스트"), {
      target: { value: "창문 너머 별빛이 반짝여요." },
    });

    await waitFor(async () => {
      expect(await store.get("guest:work-a:square-210")).toContain("창문 너머 별빛이 반짝여요.");
    });
    expect(window.localStorage.getItem("toonstudio:picture-book-hotspots:square-210")).toBeNull();

    // 핫스팟 편집기를 닫았다 다시 열어도 수정한 핫스팟이 유지된다.
    fireEvent.click(screen.getByRole("button", { name: "핫스팟 편집기 닫기" }));
    expect(screen.queryByTestId("picture-book-hotspot-editor")).toBeNull();
    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    expect(await screen.findByTestId("hotspot-box-hs-2")).toBeTruthy();
    fireEvent.click(screen.getByTestId("hotspot-box-hs-2"));
    expect((screen.getByLabelText("자막 대체 텍스트") as HTMLInputElement).value).toBe("창문 너머 별빛이 반짝여요.");

    // 컴포넌트 전체를 언마운트했다가 다시 마운트해도 Studio KV 저장소에서 복원된다.
    view.unmount();
    const remounted = render(
      <Harness
        initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true, presetId: "square-210" }}
        sourceWorkId="work-a"
        hotspotStore={store}
      />,
    );
    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    expect(await screen.findByTestId("hotspot-box-hs-2")).toBeTruthy();

    // 다른 작품으로 전환하면 이전 작품의 핫스팟 구성이 섞이지 않는다.
    remounted.rerender(
      <Harness
        initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true, presetId: "square-210" }}
        sourceWorkId="work-b"
        hotspotStore={store}
      />,
    );
    await waitFor(() => expect(screen.queryByTestId("hotspot-box-hs-2")).toBeNull());
    expect(await screen.findByTestId("hotspot-box-hs-door")).toBeTruthy();
  });

  it("저장된 그림책 핫스팟 JSON이 손상되었어도 안내 후 기본 그래프로 안전하게 폴백한다", async () => {
    const store = makeKvStore();
    await store.set("guest:work-a:square-210", "{corrupt-json");
    render(
      <Harness
        initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true, presetId: "square-210" }}
        sourceWorkId="work-a"
        hotspotStore={store}
      />,
    );

    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    expect(await screen.findByTestId("picture-book-hotspot-editor")).toBeTruthy();
    expect(screen.getByTestId("export-book-hotspot-corrupt-notice").textContent).toContain("기본 구성");
    expect(screen.getByTestId("hotspot-box-hs-door")).toBeTruthy();
  });

  it("OPFS 점유 등으로 DB 연결이 실패하면 빈 데이터로 오인하지 않고 안내 후 명시적 재연결로 기존 구성을 복구한다", async () => {
    const backedStore = makeKvStore();
    const baseGraph = createDefaultPictureBookGraph("복구 그림책");
    const firstNode = baseGraph.nodes[0]!;
    const firstHotspot = firstNode.pictureBook!.hotspots[0]!;
    const savedGraph = {
      ...baseGraph,
      nodes: [
        {
          ...firstNode,
          pictureBook: {
            ...firstNode.pictureBook!,
            hotspots: [{ ...firstHotspot, id: "hs-saved", captionKo: "저장된 그림책 핫스팟" }],
          },
        },
        ...baseGraph.nodes.slice(1),
      ],
    };
    await backedStore.set("guest:work-a:square-210", JSON.stringify(savedGraph));
    runtimeMock.acquireStudioLocalDatabase
      .mockRejectedValueOnce(new Error("OPFS ownership busy"))
      .mockResolvedValue({ asAsyncKeyValueStore: () => backedStore });

    render(
      <Harness
        initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true, presetId: "square-210" }}
        sourceWorkId="work-a"
      />,
    );

    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    expect(await screen.findByTestId("export-book-hotspot-store-error")).toBeTruthy();
    expect(screen.getByTestId("export-book-hotspot-store-error").textContent).toContain("이 화면을 닫기 전까지만 유지");
    expect(screen.queryByTestId("hotspot-box-hs-saved")).toBeNull();

    fireEvent.click(screen.getByTestId("export-book-hotspot-retry"));
    await waitFor(() => expect(runtimeMock.retryFailedStudioLocalDatabaseOpen).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId("export-book-hotspot-store-error")).toBeNull());
    expect(await screen.findByTestId("hotspot-box-hs-saved")).toBeTruthy();
  });

  it("핫스팟 저장 실패를 무음 처리하지 않고 알린 뒤 다시 연결 시 세션 편집 내용을 저장한다", async () => {
    let failWrites = true;
    const base = makeKvStore();
    const flakyStore: StudioAsyncKeyValueStore = {
      get: (key) => base.get(key),
      set: async (key, value) => {
        if (failWrites) throw new Error("quota exceeded");
        await base.set(key, value);
      },
      delete: (key) => base.delete(key),
    };

    render(
      <Harness
        initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true, presetId: "square-210" }}
        sourceWorkId="work-a"
        hotspotStore={flakyStore}
      />,
    );

    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    expect(await screen.findByTestId("picture-book-hotspot-editor")).toBeTruthy();
    expect(screen.queryByTestId("export-book-hotspot-store-error")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "핫스팟 추가" }));
    fireEvent.change(screen.getByLabelText("자막 대체 텍스트"), {
      target: { value: "재연결 후 저장될 텍스트" },
    });

    const alert = await screen.findByTestId("export-book-hotspot-store-error");
    expect(alert.textContent).toContain("저장하지 못했어요");
    expect(await base.get("guest:work-a:square-210")).toBeNull();

    failWrites = false;
    fireEvent.click(screen.getByTestId("export-book-hotspot-retry"));
    await waitFor(() => expect(screen.queryByTestId("export-book-hotspot-store-error")).toBeNull());
    expect(await base.get("guest:work-a:square-210")).toContain("재연결 후 저장될 텍스트");
  });

  it("재연결 대기 중 더 최신 편집본을 저장해도 이전 스냅샷이 덮어쓰지 않는다", async () => {
    let failWrites = true;
    let resolveRetry!: (value: boolean) => void;
    const retryPromise = new Promise<boolean>((resolve) => {
      resolveRetry = resolve;
    });
    const base = makeKvStore();
    const writtenValues: string[] = [];
    const flakyDb = {
      asAsyncKeyValueStore: () => ({
        get: (key: string) => base.get(key),
        set: async (key: string, value: string) => {
          if (failWrites) throw new Error("OPFS ownership busy");
          writtenValues.push(value);
          await base.set(key, value);
        },
        delete: (key: string) => base.delete(key),
      }),
    };
    runtimeMock.acquireStudioLocalDatabase.mockResolvedValue(flakyDb);
    runtimeMock.retryFailedStudioLocalDatabaseOpen.mockReturnValueOnce(retryPromise);

    const view = render(
      <Harness
        initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true, presetId: "square-210" }}
        sourceWorkId="work-a"
      />,
    );

    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    expect(await screen.findByTestId("picture-book-hotspot-editor")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "핫스팟 추가" }));
    fireEvent.change(screen.getByLabelText("자막 대체 텍스트"), {
      target: { value: "이전 편집본 A" },
    });
    expect(await screen.findByTestId("export-book-hotspot-store-error")).toBeTruthy();

    // 재연결을 기다리는 동안 저장소가 복구되고 새 편집본 B가 먼저 저장된다.
    fireEvent.click(screen.getByTestId("export-book-hotspot-retry"));
    failWrites = false;
    fireEvent.change(screen.getByLabelText("자막 대체 텍스트"), {
      target: { value: "최신 편집본 B" },
    });
    await waitFor(async () => {
      expect(await base.get("guest:work-a:square-210")).toContain("최신 편집본 B");
    });

    resolveRetry(true);
    await waitFor(() => expect(screen.queryByTestId("export-book-hotspot-store-error")).toBeNull());
    expect(await base.get("guest:work-a:square-210")).toContain("최신 편집본 B");
    expect(writtenValues.every((value) => !value.includes("이전 편집본 A"))).toBe(true);
    expect(writtenValues).toHaveLength(1);

    view.unmount();
    render(
      <Harness
        initial={{ ...DEFAULT_STUDIO_BOOK_LAYOUT_SPEC, enabled: true, presetId: "square-210" }}
        sourceWorkId="work-a"
      />,
    );
    fireEvent.click(screen.getByTestId("export-book-open-hotspot-editor"));
    fireEvent.click(await screen.findByTestId("hotspot-box-hs-2"));
    expect((screen.getByLabelText("자막 대체 텍스트") as HTMLInputElement).value).toBe("최신 편집본 B");
  });
});
