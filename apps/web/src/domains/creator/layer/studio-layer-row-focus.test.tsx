// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { createLayerGroup, type LayerGroup } from "./layers";
import { focusTopStudioLayerRow, keepStudioLayerRowFocus } from "./studio-layer-row-focus";
import { StudioLayerNavigator, type StudioLayerNavigatorAction } from "./StudioLayerNavigator";

import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

function button(name: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.textContent = name;
  return element;
}

describe("focusTopStudioLayerRow", () => {
  it("등록한 차례가 아니라 화면에서 맨 위에 있는 줄로 간다", () => {
    const [top, middle, removed] = [button("위"), button("가운데"), button("지운 줄")];
    document.body.append(top, middle);
    focusTopStudioLayerRow(new Map([["removed", removed], ["middle", middle], ["top", top]]));
    expect(document.activeElement).toBe(top);
  });

  it("줄이 하나도 없으면 새 레이어 단추로 간다", () => {
    const create = button("새 레이어");
    create.dataset.studioLayerQuickCreate = "true";
    document.body.append(create);
    focusTopStudioLayerRow(new Map());
    expect(document.activeElement).toBe(create);
  });
});

describe("keepStudioLayerRowFocus", () => {
  const nextFrame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });

  it("초점이 있던 단추가 꺼지거나 사라지면 방금 묶은 줄로, 없으면 맨 윗줄로 간다", async () => {
    const [top, group, member] = [button("위"), button("그룹"), button("묶기")];
    const box = document.createElement("div");
    box.dataset.studioLayerGroupSelection = "all";
    group.setAttribute("role", "treeitem");
    box.append(group);
    document.body.append(top, box, member);
    const rows = new Map([["group", group], ["top", top]]);
    member.focus();
    keepStudioLayerRowFocus(rows);
    member.disabled = true;
    await nextFrame();
    expect(document.activeElement).toBe(group);

    group.blur();
    box.dataset.studioLayerGroupSelection = "none";
    keepStudioLayerRowFocus(rows);
    await nextFrame();
    expect(document.activeElement).toBe(top);
  });

  it("초점이 다른 곳에 살아 있으면 건드리지 않는다", async () => {
    const [top, other] = [button("위"), button("다른 단추")];
    document.body.append(top, other);
    other.focus();
    keepStudioLayerRowFocus(new Map([["top", top]]));
    await nextFrame();
    expect(document.activeElement).toBe(other);
  });
});

const GROUP = createLayerGroup("folder", "인물");
const ITEMS: StudioLayerNavigatorItem[] = [
  { id: "line", type: "draw", label: "인물 선화", zIndex: 1, groupId: GROUP.id },
  { id: "back", type: "image", label: "배경 채색", zIndex: 0 },
];

function Harness() {
  const [groups, setGroups] = useState<LayerGroup[]>([GROUP]);
  const [items, setItems] = useState(ITEMS);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  function act(action: StudioLayerNavigatorAction) {
    if (action.type === "delete-items") {
      setItems((current) => current.filter((item) => !action.ids.includes(item.id)));
      setSelectedIds([]);
      return;
    }
    if (action.type !== "ungroup") return;
    setGroups([]);
    setItems((current) => current.map(({ groupId: _groupId, ...item }) => item));
  }
  return (
    <StudioLayerNavigator
      items={items}
      groups={groups}
      selectedIds={selectedIds}
      pageKey="page-focus"
      localHiddenIds={new Set()}
      onToggleLocalHidden={() => {}}
      onSelectionChange={setSelectedIds}
      onAction={act}
    />
  );
}

describe("그룹을 풀고 난 뒤의 초점", () => {
  it("검색 칸이 아니라 남은 줄에 있어 바로 누른 되돌리기가 원고로 간다", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /인물 (그룹 )?(메뉴|작업|더보기)/ }));
    fireEvent.click(await screen.findByRole("button", { name: /그룹 해제/ }));
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("treeitem"));
    expect(document.activeElement?.getAttribute("type")).not.toBe("search");
  });

  it("줄 메뉴에서 레이어를 지워도 초점이 남은 줄에 있다", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "배경 채색 레이어 작업" }));
    const remove = await screen.findByRole("button", { name: "레이어 삭제" });
    remove.focus();
    fireEvent.click(remove);
    await waitFor(() => expect(screen.queryByRole("treeitem", { name: /배경 채색/ })).toBeNull());
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("treeitem"));
  });
});
