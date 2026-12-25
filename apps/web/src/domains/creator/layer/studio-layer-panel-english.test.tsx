// @vitest-environment jsdom

/** 영어 화면의 레이어 패널에 한국어가 남지 않는지 지킨다. 레이어와 그룹 이름은 작가가 쓴 글이라 영어로 둔다. */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { studioLiveLayerResource, studioLivePageResource } from "../live/studio-live-mutation-guard";
import { resolveStudioLiveLayerOwnership, studioLiveSelectionEditGate, summarizeStudioLiveSelectionOwnership } from "../live/studio-live-layer-ownership";
import { elementLabel } from "../workspace/element-label";

import { createLayerGroup } from "./layers";
import { STUDIO_LAYER_FLAGS, STUDIO_LAYER_KINDS, STUDIO_LAYER_SMART_VIEWS } from "./studio-layer-navigator";
import { STUDIO_LAYER_COLORS, STUDIO_LAYER_ROLES } from "./studio-layer-role-color";
import { StudioLayerNavigator } from "./StudioLayerNavigator";
import { StudioLayerNavigatorItemRow } from "./StudioLayerNavigatorItemRow";

import type { ComponentProps, ReactNode } from "react";
import type { LayerGroup } from "./layers";
import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";
import type { El } from "../studio-element-model";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

// 도움말 풍선은 잠깐 머물러야 뜬다. 그 안의 글도 함께 보도록 늘 펼쳐 둔다.
vi.mock("../inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({ hint, unavailableReason, children }: {
    hint: { title: string; description: string; tip?: string }; unavailableReason?: string; children: ReactNode;
  }) => <div>{children}<p>{[hint.title, hint.description, hint.tip, unavailableReason].join(" ")}</p></div>,
}));

const inEnglish = (ko: string, en: string) => translateBilingualPair("test", ko, en);
const KINDS = ["image", "draw", "text", "bubble", "frame", "sticker", "focusLines"] as const;
const ITEMS: readonly StudioLayerNavigatorItem[] = [
  ...KINDS.map((type, zIndex) => ({ id: type, type, label: `Layer ${type}`, zIndex })),
  {
    id: "busy", type: "image", label: "Busy layer", zIndex: 7, groupId: "folder", hidden: true, locked: true, alphaLocked: true, fillReference: true,
    masked: true, maskEnabled: false, aiGenerated: true, clipBelow: true, animated: true, role: "lineart", color: "blue",
  },
  { id: "plain", type: "image", label: "Plain layer", zIndex: 8, groupId: "folder", masked: true },
  { id: "stroke", type: "draw", label: "Stroke", zIndex: 9, groupId: "ink" },
  { id: "blank", type: "text", label: "Blank", textContent: "", zIndex: 10 },
];
const GROUPS: readonly LayerGroup[] = [
  { ...createLayerGroup("folder", "Folder"), compositePath: [{ id: "outer", blendMode: "multiply", opacity: 0.5 }, { id: "mid" }, { id: "inner", clipBelow: true }] },
  { ...createLayerGroup("ink", "Ink"), hidden: true, locked: true, compositePath: [{ id: "outer", blendMode: "multiply" }] },
  createLayerGroup("empty", "Empty folder"),
];

function Panel({ selected = [], ...rest }: { selected?: readonly string[] } & Partial<ComponentProps<typeof StudioLayerNavigator>>) {
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(selected);
  return (
    <StudioLayerNavigator
      items={ITEMS} groups={GROUPS} selectedIds={selectedIds} pageKey="page" localHiddenIds={new Set(["text"])} onToggleLocalHidden={vi.fn()}
      onSelectionChange={setSelectedIds} onAction={vi.fn()} onToggleLayerSolo={vi.fn()} activeGroupId="ink" {...rest}
    />
  );
}

const korean = (container: HTMLElement) => {
  expect(container.innerHTML).not.toContain("legacyUi.");
  return hangulOnScreen(container);
};
const openMenu = (container: HTMLElement, name: string) => fireEvent.click(container.querySelector(`[aria-label="${name}"]`)!);

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 레이어 패널", () => {
  it("목록과 도움말, 빈 목록에 한글이 남지 않는다", () => {
    const { container, rerender } = render(<Panel />);
    expect(screen.getByRole("tree", { name: "Layers" })).toBeTruthy();
    expect(korean(container)).toEqual([]);
    rerender(<Panel items={[]} groups={[]} />);
    expect(korean(container)).toEqual([]);
  });

  it.each([
    ["하나", ["plain"]], ["여럿", ["image", "draw"]], ["한 장으로 합칠 수 있는 그림", ["image", "plain"]], ["숨긴 그룹 안의 것", ["stroke"]],
  ] as const)("%s를 골랐을 때의 일괄 단추와 창에 한글이 남지 않는다", (_name, selected) => {
    const { container } = render(<Panel selected={selected} soloLayerId={selected[0]} recentlyDeletedEntries={[
      { entryId: "old", kind: "layer", pageKey: "page", label: "Old layer", deletedAtIso: "2026-01-01T00:00:00.000Z", items: [] },
      { entryId: "draft", kind: "manuscript", pageKey: "page", label: "Old draft", deletedAtIso: "2026-01-01T00:00:00.000Z", items: [] },
    ]} onRestoreDeletedEntry={vi.fn()} onPurgeDeletedEntry={vi.fn()} />);
    for (const button of screen.getAllByRole("button", { name: /^(Merge|Delete .+ for good)/u })) fireEvent.click(button);
    expect(korean(container)).toEqual([]);
    openMenu(container, "More actions for selected layers");
    expect(korean(container)).toEqual([]);
    for (const button of screen.queryAllByRole("button", { name: /^Merge/u })) fireEvent.click(button);
    expect(korean(container)).toEqual([]);
  });

  it.each(ITEMS.map(({ label }) => label))("%s의 작업 창에 한글이 남지 않는다", (label) => {
    const { container } = render(<Panel selected={["image"]} />);
    openMenu(container, `Actions for ${label}`);
    expect(screen.getByRole("dialog", { name: `Actions for ${label}` })).toBeTruthy();
    expect(korean(container)).toEqual([]);
    const mergeDown = screen.getByRole<HTMLButtonElement>("button", { name: /^(Merge down|Group with below)/u });
    if (!mergeDown.disabled) fireEvent.click(mergeDown);
    expect(korean(container)).toEqual([]);
  });

  it.each(["Folder", "Ink", "Empty folder"])("%s 그룹의 작업 창에 한글이 남지 않는다", (name) => {
    const { container } = render(<Panel />);
    openMenu(container, `Actions for group ${name}`);
    expect(screen.getByRole("combobox", { name: /Folder blend mode/u })).toBeTruthy();
    expect(korean(container)).toEqual([]);
  });

  it("검색과 필터를 켠 목록과 필터 창에 한글이 남지 않는다", () => {
    const { container } = render(<Panel selected={["image", "draw"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    for (const view of STUDIO_LAYER_SMART_VIEWS) fireEvent.click(container.querySelector(`[data-studio-layer-smart-view="${view}"]`)!);
    expect(korean(container)).toEqual([]);
    for (const kind of STUDIO_LAYER_KINDS) {
      fireEvent.click(screen.getAllByRole("button", { pressed: false }).find(({ parentElement }) => parentElement?.className.includes("grid-cols-3"))!);
      expect(korean(container), kind).toEqual([]);
    }
    for (const [label, values] of [
      ["Visibility", ["visible", "hidden", "all"]], ["Lock", ["locked", "unlocked", "all"]],
      ["Role", [...STUDIO_LAYER_ROLES, "unassigned", "all"]], ["Color label", [...STUDIO_LAYER_COLORS, "none", "all"]],
    ] as const) {
      for (const value of values) {
        fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });
        expect(korean(container), value).toEqual([]);
      }
    }
    for (const checkbox of screen.getAllByRole("checkbox").slice(0, STUDIO_LAYER_FLAGS.length)) fireEvent.click(checkbox);
    fireEvent.change(screen.getByRole("textbox", { name: "New filter preset name" }), { target: { value: "Line check" } });
    fireEvent.submit(container.querySelector("[data-studio-layer-filter-preset-form]")!);
    fireEvent.click(screen.getByRole("button", { name: "Line check" }));
    expect(korean(container)).toEqual([]);
    openMenu(container, "More actions for selected layers");
    expect(korean(container)).toEqual([]);
  });

  it("여러 레이어를 한꺼번에 지우면 최근 삭제 목록에도 영어로 남는다", () => {
    const { container } = render(<Panel selected={["image", "draw", "text"]} />);
    openMenu(container, "More actions for selected layers");
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    expect(container.querySelector('button[aria-label^="Delete "][aria-label$=" for good"]')?.getAttribute("aria-label")).toMatch(/^Delete Layer \w+ and 2 more for good$/u);
    expect(korean(container)).toEqual([]);
  });

  it("행을 아주 많이 그릴 때의 안내에도 한글이 남지 않는다", () => {
    const many = Array.from({ length: 900 }, (_, zIndex) => ({ id: `many-${zIndex}`, type: "draw", label: `Stroke ${zIndex}`, zIndex }));
    const { container } = render(<Panel items={many} groups={[]} selected={["many-0"]} />);
    const more = () => container.querySelector<HTMLButtonElement>("[data-studio-layer-render-more]");
    expect(more()?.textContent).toMatch(/^Show \d+ more rows$/u);
    expect(korean(container)).toEqual([]);
    while (more()) fireEvent.click(more()!);
    expect(container.querySelector("[data-studio-layer-render-cap]")).toBeTruthy();
    expect(korean(container)).toEqual([]);
  }, 60_000);

  it("키보드로 순서를 바꾸고 클리핑할 때의 낭독도 영어다", () => {
    const { container } = render(<Panel selected={["draw"]} />);
    const spoken = () => container.querySelector('p[aria-live="polite"].sr-only')?.textContent;
    const row = container.querySelector<HTMLElement>("#studio-layer-draw")!;
    fireEvent.keyDown(row, { key: "]", code: "BracketRight", ctrlKey: true });
    expect(spoken()).toBe("Moved the layer one step forward.");
    fireEvent.keyDown(row, { key: "g", code: "KeyG", ctrlKey: true, altKey: true });
    expect(spoken()).toBe("Clipped Layer draw to the layer below.");
    fireEvent.keyDown(container.querySelector<HTMLElement>("#studio-layer-image")!, { key: "g", code: "KeyG", ctrlKey: true, altKey: true });
    expect(spoken()).toBe("The bottom layer can't have a clipping mask.");
  });
});

describe("영어 화면의 함께 그리기 표시", () => {
  const lock = (resource: string, displayName: string, sessionId = "peer") => ({
    resource, leaseUntil: Date.now() + 60_000, owner: { sessionId, displayName },
  }) as unknown as Parameters<typeof resolveStudioLiveLayerOwnership>[0]["locks"][number];
  const ownershipOf = (locks: Parameters<typeof resolveStudioLiveLayerOwnership>[0]["locks"], elementId = "image") =>
    resolveStudioLiveLayerOwnership({ pageId: "page", elementId, locks, selfSessionId: "me" });

  it.each([
    ["페이지", lock(studioLivePageResource("page"), "Mina"), "Mina · editing the page"],
    ["레이어", lock(studioLiveLayerResource("page", "image"), "Mina"), "Mina · editing this layer"],
    ["이름 없는 참가자", lock(studioLiveLayerResource("page", "image"), ""), "Someone · editing this layer"],
    ["나", lock(studioLiveLayerResource("page", "image"), "Me", "me"), "you're editing"],
  ])("%s 잠금을 영어로 알려 준다", (_name, held, status) => {
    const { container } = render(
      <StudioLayerNavigatorItemRow
        item={ITEMS[0]!} rowKey="image" level={1} kind="image" groupName="Folder" effectivelyHidden={false} locallyHidden effectivelyLocked={false}
        statusLabel="" selected current={false} selectionCount={2} tabStop renameInput={null} mobileMultiSelect={false} readOnly={false} hiddenByGroup
        lockedByGroup={false} actionOpen={false} actionPopoverId="menu" liveOwnership={ownershipOf([held])}
        expressionColor={{ expressionMode: "gray", layerColorTint: { enabled: true, mainColor: "#0000ff", subColor: "#ffffff" }, watercolorEdge: { enabled: true, opacity: 100, darkness: 50 } } as never}
        stableHandlers={{ registerRowRef: vi.fn(), onToggleItemClipBelow: vi.fn(), onToggleItemAlphaLock: vi.fn(), onToggleItemReference: vi.fn() } as never}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "How clip, alpha lock, and reference differ" }));
    expect(container.querySelector("[data-studio-live-ownership-badge]")?.getAttribute("aria-label")).toBe(status);
    expect(korean(container)).toEqual([]);
  });

  it("고른 레이어를 다른 사람이 쓰는 중이면 까닭을 영어로 말한다", () => {
    const mina = ownershipOf([lock(studioLiveLayerResource("page", "image"), "Mina")]);
    const mine = ownershipOf([lock(studioLiveLayerResource("page", "image"), "Me", "me")]);
    const spoken = (selectedIds: readonly string[], entries: readonly (readonly [string, typeof mina])[]) => {
      const input = { selectedIds, ownershipByItemId: new Map(entries) };
      return [summarizeStudioLiveSelectionOwnership(input, inEnglish).bannerLabel, studioLiveSelectionEditGate(input, inEnglish).reason];
    };
    const all = [
      spoken(["image"], [["image", mina]]), spoken(["image", "draw"], [["image", mina], ["draw", mina]]), spoken(["image", "draw"], [["image", mina]]),
      spoken(["image"], [["image", mine]]), spoken(["image", "draw"], [["image", mine]]), spoken(["image", "draw"], [["image", { ...mina, ownerDisplayName: null }]]),
    ].flat().filter((text) => text !== null);
    expect(all).toHaveLength(10);
    expect(all.filter((text) => /[가-힣]/u.test(text))).toEqual([]);
  });
});

describe("이름을 짓지 않은 레이어", () => {
  it("영어 화면에서는 영어로 부른다", () => {
    const el = (value: object) => value as unknown as El;
    expect([
      el({ type: "text", text: "" }), el({ type: "bubble", variant: "thought" }), el({ type: "sticker", text: "!" }), el({ type: "draw" }), el({ type: "frame" }),
      el({ type: "image" }), el({ type: "focusLines" }), el({ type: "speedLines" }), el({ type: "adjustment" }),
    ].map(elementLabel)).toEqual(["T Text", "Thought balloon", "! sticker", "Drawing", "Cut", "Image", "Focus lines", "Speed lines", "Item"]);
  });
});
