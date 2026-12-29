// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_VRM_1_PUBLIC_LICENSE_URL } from "./studio-vrm-license-metadata";
import { inspectStudioVrmLicenseAuthority } from "./studio-vrm-license-product-gate";
import { StudioVrmCharacterLibraryPanel } from "./StudioVrmCharacterLibraryPanel";
import { SAMPLE_VRM_ENTRIES } from "./vrm-library";

import type { VrmLibraryEntry } from "./vrm-library";
import type { ComponentProps } from "react";

import { useI18n } from "@/shared/lib/i18n";

type PanelProps = ComponentProps<typeof StudioVrmCharacterLibraryPanel>;

class CharacterLibraryIntersectionObserver implements IntersectionObserver {
  static instances: CharacterLibraryIntersectionObserver[] = [];

  readonly root: Element | Document | null = null;
  readonly rootMargin: string;
  readonly scrollMargin: string = "0px";
  readonly thresholds: ReadonlyArray<number> = [0];
  private target: Element | null = null;

  constructor(
    private readonly callback: IntersectionObserverCallback,
    options: IntersectionObserverInit = {},
  ) {
    this.root = options.root ?? null;
    this.rootMargin = options.rootMargin ?? "0px";
    CharacterLibraryIntersectionObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.target = target;
  }

  unobserve(): void {
    this.target = null;
  }

  disconnect(): void {
    this.target = null;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  /** Test helper — fire one intersecting notification for the observed sentinel. */
  trigger(isIntersecting = true): void {
    if (!this.target) return;
    this.callback(
      [{ isIntersecting, target: this.target } as IntersectionObserverEntry],
      this,
    );
  }
}

function createEntry(
  id: string,
  name: string,
  source: VrmLibraryEntry["source"] = "sample",
  patch: Partial<VrmLibraryEntry> = {},
): VrmLibraryEntry {
  return {
    id,
    name,
    source,
    thumbnail: null,
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  };
}

function createDefaultProps(): PanelProps {
  return {
    hidden: false,
    entries: [createEntry("sample-1", "샘플 모델")],
    recentCharacterIds: [],
    libraryStatus: "ready",
    libraryError: "",
    activeModelId: "sample-1",
    deletingModelId: null,
    modelStatus: "ready",
    isUploading: false,
    onFileChange: vi.fn(),
    onSelect: vi.fn(),
    onDelete: vi.fn(),
    onCollapse: vi.fn(),
    onRetry: vi.fn(),
  };
}

function renderPanel(overrides: Partial<PanelProps> = {}) {
  const props = { ...createDefaultProps(), ...overrides };
  return { props, ...render(<StudioVrmCharacterLibraryPanel {...props} />) };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  CharacterLibraryIntersectionObserver.instances.length = 0;
  vi.stubGlobal("IntersectionObserver", CharacterLibraryIntersectionObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("StudioVrmCharacterLibraryPanel", () => {
  it("실제 라이브러리에서 원고 캐릭터 17종의 캐스팅 초상화가 원래 모델을 선택한다", () => {
    const view = renderPanel({ entries: SAMPLE_VRM_ENTRIES, activeModelId: "" });
    fireEvent.click(screen.getByRole("button", { name: /캐릭터 5명 더 보기/ }));
    for (const entry of SAMPLE_VRM_ENTRIES) {
      const image = view.container.querySelector(`img[src="${entry.thumbnail}"]`);
      const card = image?.closest("button");
      if (!card) throw new Error(`${entry.id} 캐스팅 카드 누락`);
      fireEvent.click(card);
      expect(view.props.onSelect).toHaveBeenLastCalledWith(entry);
    }
  });
  it("renders loading, error, upload-empty, and search-no-result states", () => {
    const view = renderPanel({ entries: [], libraryStatus: "loading" });

    expect(screen.getByText("저장된 캐릭터를 불러오는 중이에요.")).toBeTruthy();
    expect(screen.getByText(/업로드한 캐릭터가 아직 없어요/)).toBeTruthy();
    expect(view.container.querySelector('[role="tabpanel"]')?.getAttribute("aria-busy")).toBe("true");

    view.rerender(
      <StudioVrmCharacterLibraryPanel
        {...view.props}
        entries={[]}
        libraryStatus="error"
        libraryError="라이브러리를 읽지 못했습니다."
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("라이브러리를 읽지 못했습니다.");
    fireEvent.click(screen.getByRole("button", { name: "라이브러리 다시 불러오기" }));
    expect(view.props.onRetry).toHaveBeenCalledOnce();

    view.rerender(
      <StudioVrmCharacterLibraryPanel
        {...view.props}
        entries={[createEntry("sample-vrm", "루미")]}
        libraryStatus="ready"
      />,
    );
    fireEvent.change(screen.getByLabelText("캐릭터 라이브러리 검색"), {
      target: { value: "없는 캐릭터" },
    });
    expect(screen.getByText(/"없는 캐릭터"와 일치하는 캐릭터가 없어요/)).toBeTruthy();
    expect(screen.getByText("표시 0/0명")).toBeTruthy();
  });

  it("filters entries, resets the visible batch, and expands or collapses pagination", () => {
    const entries = Array.from({ length: 14 }, (_, index) =>
      createEntry(
        `character-${index + 1}`,
        `캐릭터 ${String(index + 1).padStart(2, "0")}`,
        "sqlite-opfs",
      ),
    );
    const onCollapse = vi.fn();
    renderPanel({ entries, onCollapse });

    expect(screen.getByText("표시 12/14명")).toBeTruthy();
    expect(screen.queryByText("캐릭터 13")).toBeNull();
    expect(screen.getByText(/스크롤하면 자동으로 더 표시/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /캐릭터 2명 더 보기/ }));
    expect(screen.getByText("표시 14/14명")).toBeTruthy();
    expect(screen.getByText("캐릭터 13")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "처음 12명만 보기" }));
    expect(onCollapse).toHaveBeenCalledOnce();
    expect(screen.getByText("표시 12/14명")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /캐릭터 2명 더 보기/ }));
    fireEvent.change(screen.getByLabelText("캐릭터 라이브러리 검색"), {
      target: { value: "캐릭터 14" },
    });
    expect(screen.getByText("표시 1/1명")).toBeTruthy();
    expect(screen.getByText("캐릭터 14")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("캐릭터 라이브러리 검색"), {
      target: { value: "" },
    });
    expect(screen.getByText("표시 12/14명")).toBeTruthy();
    expect(screen.queryByText("캐릭터 13")).toBeNull();
  });

  it("expands the local window when the infinite-scroll sentinel intersects", () => {
    const entries = Array.from({ length: 14 }, (_, index) =>
      createEntry(
        `character-${index + 1}`,
        `캐릭터 ${String(index + 1).padStart(2, "0")}`,
        "sqlite-opfs",
      ),
    );
    renderPanel({ entries });

    expect(screen.getByText("표시 12/14명")).toBeTruthy();
    expect(screen.queryByText("캐릭터 13")).toBeNull();

    const observer = CharacterLibraryIntersectionObserver.instances.at(-1);
    expect(observer).toBeTruthy();
    act(() => {
      observer?.trigger(true);
    });

    expect(screen.getByText("표시 14/14명")).toBeTruthy();
    expect(screen.getByText("캐릭터 13")).toBeTruthy();
  });

  it("requests only the current 12-entry thumbnail window and advances durable metadata pages", () => {
    const entries = Array.from({ length: 14 }, (_, index) =>
      createEntry(`paged-${index + 1}`, `페이지 캐릭터 ${index + 1}`, "sqlite-opfs"),
    );
    const onVisibleWindowChange = vi.fn();
    const onLoadMore = vi.fn();
    renderPanel({
      entries,
      hasMoreEntries: true,
      onLoadMore,
      onVisibleWindowChange,
    });

    expect(onVisibleWindowChange).toHaveBeenLastCalledWith(entries.slice(0, 12));
    fireEvent.click(screen.getByRole("button", { name: /캐릭터 2명 더 보기/ }));
    expect(onVisibleWindowChange).toHaveBeenLastCalledWith(entries.slice(2, 14));
    fireEvent.click(screen.getByRole("button", {
      name: "저장된 캐릭터 다음 페이지 불러오기",
    }));
    expect(onLoadMore).toHaveBeenCalledOnce();
  });

  it("loads the next durable page when the sentinel intersects after the local window is exhausted", () => {
    const entries = Array.from({ length: 12 }, (_, index) =>
      createEntry(`paged-${index + 1}`, `페이지 캐릭터 ${index + 1}`, "sqlite-opfs"),
    );
    const onLoadMore = vi.fn();
    renderPanel({
      entries,
      hasMoreEntries: true,
      onLoadMore,
    });

    expect(screen.getByRole("button", {
      name: "저장된 캐릭터 다음 페이지 불러오기",
    })).toBeTruthy();

    const observer = CharacterLibraryIntersectionObserver.instances.at(-1);
    expect(observer).toBeTruthy();
    act(() => {
      observer?.trigger(true);
    });
    expect(onLoadMore).toHaveBeenCalledOnce();
  });

  it("localizes bundled names reactively while preserving canonical and uploaded-name search", () => {
    const bundled = createEntry(
      "quaternius-modular-male-adventurer",
      "Quaternius Adventurer (Male)",
    );
    const uploaded = createEntry("uploaded", "My OC 캐릭터", "sqlite-opfs");
    renderPanel({
      entries: [bundled, uploaded],
      recentCharacterIds: [bundled.id, uploaded.id],
      activeModelId: bundled.id,
    });

    expect(screen.getAllByText("쿼터니어스 모험가 (남성)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("My OC 캐릭터").length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("캐릭터 라이브러리 검색"), {
      target: { value: "Adventurer" },
    });
    expect(screen.getByText("표시 1/1명")).toBeTruthy();
    expect(screen.getByRole("button", { name: "쿼터니어스 모험가 (남성) 선택" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("캐릭터 라이브러리 검색"), {
      target: { value: "" },
    });
    act(() => {
      useI18n.setState({ lang: "ja" });
    });

    expect(screen.getAllByText("クォータニアス 冒険者（男性）").length).toBeGreaterThan(0);
    expect(screen.getAllByText("My OC 캐릭터").length).toBeGreaterThan(0);
  });

  it("열려 있는 인물은 다시 불러오지 않고 실패한 인물은 최근 목록과 전체 목록 모두에서 재시도한다", () => {
    const entry = createEntry("current", "수아", "sqlite-opfs");
    const view = renderPanel({ entries: [entry], activeModelId: entry.id, recentCharacterIds: [entry.id] });
    const cards = () => [screen.getByRole("button", { name: "수아" }), screen.getByRole("button", { name: "수아 선택" })];
    expect(screen.queryByText("최근 캐릭터")).toBeNull();
    for (const card of screen.getAllByRole("button", { name: "수아 선택" })) {
      expect(card.hasAttribute("disabled")).toBe(true);
      fireEvent.click(card);
    }
    expect(view.props.onSelect).not.toHaveBeenCalled();
    view.rerender(<StudioVrmCharacterLibraryPanel {...view.props} modelStatus="loading" />);
    for (const card of cards()) expect(card.hasAttribute("disabled")).toBe(true);
    view.rerender(<StudioVrmCharacterLibraryPanel {...view.props} modelStatus="error" />);
    for (const card of cards()) {
      expect(card.hasAttribute("disabled")).toBe(false);
      fireEvent.click(card);
    }
    expect(view.props.onSelect).toHaveBeenCalledTimes(2);
    expect(view.props.onSelect).toHaveBeenLastCalledWith(entry);
  });

  it("preserves recent character order and selects a recent entry once", () => {
    const entries = [
      createEntry("one", "하나", "sqlite-opfs"),
      createEntry("two", "둘", "sqlite-opfs"),
      createEntry("three", "셋", "sqlite-opfs"),
    ];
    const onSelect = vi.fn();
    renderPanel({
      entries,
      recentCharacterIds: ["three", "missing", "one", "two"],
      activeModelId: "one",
      onSelect,
    });

    const recentButtons = screen.getByText("최근 캐릭터").nextElementSibling;
    if (!(recentButtons instanceof HTMLElement)) throw new Error("missing recent character controls");
    expect(Array.from(recentButtons.querySelectorAll("button"), (button) => button.textContent)).toEqual([
      "셋",
      "하나",
      "둘",
    ]);

    fireEvent.click(within(recentButtons).getByRole("button", { name: "셋" }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith(entries[2]);
  });

  it("reflects active, deleting, and uploading transactions without enabling duplicate actions", () => {
    const uploaded = createEntry("uploaded", "업로드 모델", "sqlite-opfs");
    renderPanel({
      entries: [createEntry("sample", "샘플 모델"), uploaded],
      activeModelId: uploaded.id,
      deletingModelId: uploaded.id,
      modelStatus: "loading",
      isUploading: true,
    });

    const uploadButton = screen.getByRole("button", { name: "VRM 업로드" }) as HTMLButtonElement;
    const activeButton = screen.getByRole("button", { name: "업로드 모델 선택" }) as HTMLButtonElement;
    const deleteButton = screen.getByRole("button", { name: "업로드 모델 삭제" }) as HTMLButtonElement;

    expect(uploadButton.disabled).toBe(true);
    expect(activeButton.disabled).toBe(true);
    expect(activeButton.getAttribute("aria-pressed")).toBe("true");
    expect(activeButton.parentElement?.className).toContain("border-accent/60");
    expect(deleteButton.disabled).toBe(true);
    expect(deleteButton.querySelector(".animate-spin")).toBeTruthy();
    expect(viewBusyState()).toBe("true");
  });

  it("keeps thumbnails contained and distinguishes bundled and uploaded assets", () => {
    const view = renderPanel({
      entries: [
        createEntry("sample", "썸네일 샘플", "sample", { thumbnail: "data:image/png;base64,sample" }),
        createEntry("uploaded", "사용자 모델", "sqlite-opfs"),
      ],
      activeModelId: "sample",
    });

    const thumbnail = view.container.querySelector("img");
    expect(thumbnail?.getAttribute("alt")).toBe("");
    expect(thumbnail?.className).toContain("object-contain");
    expect(screen.getByText("기본 제공")).toBeTruthy();
    expect(screen.getByText("이 기기")).toBeTruthy();
  });

  it("shows unknown and restricted rights without disabling local model selection", () => {
    const restrictedAuthority = inspectStudioVrmLicenseAuthority({
      extensions: {
        VRMC_vrm: {
          specVersion: "1.0",
          meta: {
            name: "재배포 금지 모델",
            authors: ["Creator"],
            licenseUrl: STUDIO_VRM_1_PUBLIC_LICENSE_URL,
            allowRedistribution: false,
          },
        },
      },
    });
    const unknown = createEntry("unknown", "미확인 모델", "sqlite-opfs");
    const restricted = createEntry("restricted", "제한 모델", "sqlite-opfs", {
      licenseAuthority: restrictedAuthority,
    });
    const onSelect = vi.fn();
    renderPanel({ entries: [unknown, restricted], activeModelId: "none", onSelect });

    expect(screen.getByText("권리 미확인")).toBeTruthy();
    expect(screen.getByText("재배포 제한")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "미확인 모델 선택" }));
    expect(onSelect).toHaveBeenCalledWith(unknown);
    fireEvent.click(screen.getByText("재배포 제한"));
    expect(screen.getByText("원본 파일 재배포 금지")).toBeTruthy();
    expect(screen.getByRole("link", { name: /라이선스 문서/ }).getAttribute("href"))
      .toBe(STUDIO_VRM_1_PUBLIC_LICENSE_URL);
  });

  it("shows the bundled license notice on the AliciaSolid card and none on other bundled cards", () => {
    const alicia = createEntry("alicia", "아리시아", "sample", {
      licenseNotice: {
        label: "니코니 솔리드 라이선스",
        summary:
          "Alicia Solid · © DWANGO Co., Ltd. — 니코니 솔리드 라이선스가 적용돼요. 재배포·2차 이용 시 이 라이선스 고지가 필요해요.",
        licenseUrl: "https://3d.nicovideo.jp/alicia/rule.html",
      },
    });
    // production 카탈로그에 실제로 노출되는 다른 번들 모델 (고지 없음)
    const plain = createEntry("rubin", "루빈", "sample");
    const view = renderPanel({ entries: [alicia, plain], activeModelId: "alicia" });

    // 접힌 상태에서도 라이선스 이름이 카드에 보여야 사용자가 도달 가능하다.
    expect(screen.getByText("니코니 솔리드 라이선스")).toBeTruthy();
    const notice = view.container.querySelector(
      '[data-studio-vrm-bundled-license-notice="alicia"]',
    );
    expect(notice).toBeTruthy();
    expect(
      view.container.querySelectorAll("[data-studio-vrm-bundled-license-notice]"),
    ).toHaveLength(1);

    fireEvent.click(screen.getByText("니코니 솔리드 라이선스"));
    expect(screen.getByText(/© DWANGO Co\., Ltd\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: /라이선스 문서/ }).getAttribute("href"))
      .toBe("https://3d.nicovideo.jp/alicia/rule.html");
  });

  it("owns a multiple .vrm file picker and forwards its change exactly once", () => {
    const onFileChange = vi.fn();
    const view = renderPanel({ onFileChange });
    const fileInput = screen.getByLabelText("VRM 캐릭터 파일 선택") as HTMLInputElement;
    const inputClick = vi.spyOn(fileInput, "click");

    expect(fileInput.accept).toBe(".vrm");
    expect(fileInput.multiple).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "VRM 업로드" }));
    expect(inputClick).toHaveBeenCalledOnce();

    fireEvent.change(fileInput, {
      target: { files: [new File(["vrm"], "character.vrm", { type: "model/gltf-binary" })] },
    });
    expect(onFileChange).toHaveBeenCalledOnce();
    expect(view.container.querySelector('input[type="file"]')).toBe(fileInput);
  });

  it("selects and deletes exactly once while stopping delete click propagation", () => {
    const entry = createEntry("uploaded", "업로드 대상", "sqlite-opfs");
    const onSelect = vi.fn();
    const onDelete = vi.fn();
    const onOuterClick = vi.fn();
    const props = {
      ...createDefaultProps(),
      entries: [entry],
      activeModelId: "different",
      onSelect,
      onDelete,
    };
    render(<StudioVrmCharacterLibraryPanel {...props} />);
    document.body.addEventListener("click", onOuterClick, { once: true });

    fireEvent.click(screen.getByRole("button", { name: "업로드 대상 삭제" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledWith(entry);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onOuterClick).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "업로드 대상 선택" }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith(entry);
    expect(onOuterClick).toHaveBeenCalledOnce();
  });

  it("포인터 종류와 관계없이 삭제 버튼은 44px 이상이며 검색과 업로드에 초점 표시가 있다", () => {
    renderPanel({ entries: [createEntry("uploaded", "접근성 모델", "sqlite-opfs")] });

    const panel = document.querySelector('[role="tabpanel"]');
    const search = screen.getByLabelText("캐릭터 라이브러리 검색");
    const upload = screen.getByRole("button", { name: "VRM 업로드" });
    const deleteButton = screen.getByRole("button", { name: "접근성 모델 삭제" });

    expect(panel?.id).toBe("vrm-character-section-library");
    expect(panel?.getAttribute("aria-labelledby")).toBe("vrm-character-subtab-library");
    expect(search.className).toContain("focus-visible:outline");
    expect(search.className).toContain("min-h-11");
    expect(upload.className).toContain("min-h-11");
    expect(deleteButton.classList.contains("size-11")).toBe(true);
  });

  it("enforces 44px touch targets, explicit reduced-motion transitions, keep-all copy, and flattened disclosures", () => {
    const alicia = createEntry("alicia", "아리시아", "sample", {
      licenseNotice: {
        label: "니코니 솔리드 라이선스",
        summary: "Alicia Solid · © DWANGO Co., Ltd.",
        licenseUrl: "https://3d.nicovideo.jp/alicia/rule.html",
      },
    });
    const uploaded = createEntry("uploaded", "업로드 모델", "sqlite-opfs", {
      byteSize: 2_621_440,
      licenseAuthority: inspectStudioVrmLicenseAuthority({
        extensions: {
          VRMC_vrm: {
            specVersion: "1.0",
            meta: {
              name: "검증 모델",
              authors: ["Creator"],
              licenseUrl: STUDIO_VRM_1_PUBLIC_LICENSE_URL,
              allowRedistribution: true,
            },
          },
        },
      }),
    });
    const view = renderPanel({
      entries: [alicia, uploaded],
      recentCharacterIds: [uploaded.id],
      activeModelId: alicia.id,
    });

    // Studio3dLocalLimitNotice and Rights BOM disclosures remain intact.
    const localLimitNotice = screen.getByTestId("studio-3d-local-limit-notice");
    expect(localLimitNotice).toBeTruthy();
    expect(localLimitNotice.parentElement?.className).toContain("tabular-nums");
    const conditions = localLimitNotice.closest("details");
    expect(conditions?.open).toBe(false);
    expect(screen.getByRole("searchbox").closest("details")).toBeNull();
    fireEvent.click(screen.getByText("저장 용량과 모델 이용 조건"));
    expect(conditions?.open).toBe(true);
    expect(conditions?.textContent).toContain("모델 파일을 포함한 보관·내보내기·공유");
    const licenseDetails = view.container.querySelector("[data-studio-vrm-license-authority]");
    expect(licenseDetails).toBeTruthy();
    const bundledNoticeDetails = view.container.querySelector('[data-studio-vrm-bundled-license-notice="alicia"]');
    expect(bundledNoticeDetails).toBeTruthy();

    // License document links inside disclosures also meet 44px touch targets and reduced-motion guards.
    for (const disclosure of [licenseDetails, bundledNoticeDetails]) {
      const docLink = disclosure?.querySelector("a");
      expect(docLink).toBeTruthy();
      expect(docLink?.className).toContain("min-h-11");
      expect(docLink?.className).toContain("motion-reduce:transition-none");
      expect(docLink?.className).toContain("[word-break:keep-all]");
    }

    // External resource links (VRoid Hub, Booth, vroid.com/studio) use 44px touch targets without nested borders.
    const externalHrefs = [
      "https://hub.vroid.com",
      "https://booth.pm/ko/search/VRM?max_price=0",
      "https://vroid.com/studio",
    ];
    for (const href of externalHrefs) {
      const link = view.container.querySelector(`a[href="${href}"]`);
      expect(link, `missing external link ${href}`).toBeTruthy();
      expect(link?.className).toContain("min-h-11");
      expect(link?.className).not.toContain("py-1.5");
      expect(link?.className).toContain("motion-reduce:transition-none");
      expect(link?.className).toContain("[word-break:keep-all]");
      expect(link?.className).not.toMatch(/(?:^|\s)border(?:\s|$)/u);
    }

    // Recent filter button and card select buttons carry explicit transitions, reduced-motion guard, and keep-all.
    const recentButton = screen.getByRole("button", { name: "업로드 모델" });
    expect(recentButton.className).toContain("min-h-11");
    expect(recentButton.className).toContain("motion-reduce:transition-none");
    expect(recentButton.className).toContain("[word-break:keep-all]");
    expect(recentButton.className).toContain("focus-visible:outline");

    const cardSelectButton = screen.getByRole("button", { name: "업로드 모델 선택" });
    expect(cardSelectButton.className).toContain("min-h-[6.25rem]");
    expect(cardSelectButton.className).toContain("motion-reduce:transition-none");
    expect(cardSelectButton.className).toContain("[word-break:keep-all]");

    // Zero nested <details>, zero nested bordered boxes inside <details>, zero transition-all / backdrop-blur.
    expect(view.container.querySelectorAll("details details")).toHaveLength(0);
    for (const details of Array.from(view.container.querySelectorAll("details"))) {
      const summary = details.querySelector(":scope > summary");
      expect(summary?.className).toContain("min-h-11");
      expect(summary?.className).toContain("motion-reduce:transition-none");
      const chevron = summary?.querySelector("svg:last-child");
      const chevronClass = chevron?.getAttribute("class") ?? "";
      expect(chevronClass).toMatch(/group-open\/[a-z-]+:rotate-180/u);
      expect(chevronClass).toContain("motion-reduce:transition-none");
      for (const descendant of Array.from(details.querySelectorAll("*"))) {
        const cls = descendant.getAttribute("class") ?? "";
        expect(cls).not.toMatch(/(?:^|\s)border(?:\s|$)/u);
      }
    }

    for (const node of Array.from(view.container.querySelectorAll("*"))) {
      const cls = node.getAttribute("class") ?? "";
      expect(cls).not.toContain("transition-all");
      expect(cls).not.toContain("backdrop-blur");
    }
  });

  it("renders 1px inset hairline preview frames, tabular-nums counts/sizes, and zero Hangul in English locale", () => {
    const uploaded = createEntry("uploaded-en", "Uploaded Model", "sqlite-opfs", {
      byteSize: 2_621_440,
      licenseAuthority: inspectStudioVrmLicenseAuthority({
        extensions: {
          VRMC_vrm: {
            specVersion: "1.0",
            meta: {
              name: "Uploaded Model",
              authors: ["Creator"],
              licenseUrl: STUDIO_VRM_1_PUBLIC_LICENSE_URL,
              allowRedistribution: false,
            },
          },
        },
      }),
    });
    const entries = [
      uploaded,
      ...Array.from({ length: 13 }, (_, index) =>
        createEntry(`extra-${index + 1}`, `Extra ${index + 1}`, "sqlite-opfs", { byteSize: 512_000 }),
      ),
    ];

    const view = renderPanel({
      entries,
      recentCharacterIds: [uploaded.id],
      activeModelId: "",
    });

    // Preview frames use the theme-guarded 1px inset hairline without double card borders.
    const frames = Array.from(view.container.querySelectorAll("[data-preview-ready]"));
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) {
      expect(frame.className).toContain("outline-1");
      expect(frame.className).toContain("-outline-offset-1");
      expect(frame.className).toContain("outline-black/10");
      expect(frame.className).toContain("dark:outline-white/10");
      expect(frame.className).toContain("[[data-theme=light]_&]:outline-black/10");
      expect(frame.className).toContain("[[data-theme=dark]_&]:outline-white/10");
      expect(frame.parentElement?.className).not.toContain("border-line");
    }

    // Counts and byte sizes share tabular-nums.
    expect(screen.getByText("표시 12/14명").className).toContain("tabular-nums");
    const sizeLabel = screen.getByText("2.5 MB");
    expect(sizeLabel.className).toContain("tabular-nums");
    expect(screen.getByRole("button", { name: /캐릭터 2명 더 보기/ }).className).toContain("tabular-nums");

    // Switching to English must keep all visible copy free of Hangul.
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(screen.getByText("Showing 12 of 14").className).toContain("tabular-nums");
    expect(screen.getByText("2.5 MB").className).toContain("tabular-nums");
    expect(view.container.textContent).not.toMatch(/[가-힣]/u);
  });
});

function viewBusyState() {
  return document.querySelector('[role="tabpanel"]')?.getAttribute("aria-busy");
}
