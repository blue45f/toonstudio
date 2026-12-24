// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioShiftDrawingSection } from "./StudioShiftDrawingSection";

import type { StudioPageMove, StudioPageMovePlanner } from "../canvas/studio-page-canvas-size";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

const measured = vi.hoisted(() => ({ inks: new Map<string, unknown>() }));
vi.mock("./studio-image-ink", () => ({ useStudioImageInk: () => measured.inks }));

afterEach(() => { cleanup(); measured.inks = new Map(); });

const cut = (id: string, y: number, height: number, extra: Partial<El> = {}) => ({ id, type: "frame", x: 0, y, width: 720, height, ...extra }) as El;
const image = (id: string, y: number, height: number, extra: Partial<El> = {}) =>
  ({ id, type: "image", src: `/${id}.png`, x: 40, y, width: 300, height, rotation: 0, ...extra }) as El;

/** 단추를 누르면 받은 계산을 지금 원고에 대고 실제로 넣는 화면. */
function Page({ start, selectedIds, leftTeamPins = 0, applied, canvasH = 2000 }: {
  start: El[]; selectedIds?: readonly string[]; leftTeamPins?: number; applied: (move: StudioPageMove) => void; canvasH?: number;
}) {
  const [page, setPage] = useState<PageState>({ id: "p1", elements: start, bg: "#fff", bgGrad: null, canvasH });
  const onApplyMove = (plan: StudioPageMovePlanner) => {
    const move = plan(page);
    if (!move) return null;
    applied(move);
    setPage({ ...page, elements: move.elements, canvasH: move.size.height });
    return { leftTeamPins };
  };
  return <StudioShiftDrawingSection elements={page.elements} canvasWidth={720} canvasHeight={page.canvasH} initialAnchorY={700} selectedIds={selectedIds} onApplyMove={onApplyMove} />;
}

function open(ui: React.ReactElement) {
  const view = render(ui);
  const root = view.container.querySelector<HTMLDetailsElement>('details[data-studio-shift-drawing="true"]')!;
  root.open = true;
  fireEvent(root, new Event("toggle"));
  return view;
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (name: string, value: string) => fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value } });

describe("세로 여백 넣기·빼기 패널", () => {
  it("누르기 전에 무엇이 바뀌는지 적고, 누르면 아래의 것을 내리고 페이지를 늘린다", () => {
    const applied = vi.fn();
    open(<Page applied={applied} start={[cut("a", 100, 500), cut("across", 650, 200), cut("b", 900, 400), image("ink", 1000, 100, { hidden: true, locked: true })]} />);
    press("장면 전환 +600px");
    expect(screen.getByText("2000px → 2600px")).toBeDefined();
    expect(screen.getByText("아래에 있는 것 2개가 600px 내려가고, 페이지는 2600px가 돼요.")).toBeDefined();
    expect(screen.getByText("기준선에 걸친 컷 1개는 그만큼 길어져요.")).toBeDefined();
    expect(screen.getByText("그중 숨긴 것 1개도 함께 움직여요.")).toBeDefined();
    expect(screen.getByText("그중 잠근 것 1개도 잠긴 채로 함께 움직여요.")).toBeDefined();
    press("여백 추가 적용");
    expect(applied).toHaveBeenCalledOnce();
    expect(applied.mock.calls[0]![0]).toMatchObject({
      size: { width: 720, height: 2600 },
      elements: [{ id: "a", y: 100 }, { id: "across", y: 650, height: 800 }, { id: "b", y: 1500 }, { id: "ink", y: 1600, hidden: true, locked: true }],
    });
    expect(screen.getByRole("status").textContent).toBe("600px을 넣었어요. 되돌리기 한 번으로 돌아와요.");
    expect(screen.getByText("2600px → 3200px")).toBeDefined();
  });

  it("마스크로 한 곳에만 건 보정이 어긋날 수 있으면 누르기 전에 몇 개인지 알린다", () => {
    const tone = { id: "tone", type: "adjustment", x: 0, y: 0, width: 720, height: 2000, rotation: 0, adjustment: "hue", parameters: {}, clipToBelow: false } as unknown as El;
    const { unmount } = open(<Page applied={vi.fn()} start={[cut("b", 900, 400), { ...tone, maskSrc: "/mask.png" } as El]} />);
    expect(screen.getByText("마스크로 한 곳에만 건 보정 1개는 제자리에 남아요. 옮겨지는 그림과 어긋날 수 있어요.")).toBeDefined();
    unmount();
    open(<Page applied={vi.fn()} start={[cut("b", 900, 400), tone]} />);
    expect(screen.queryByText(/한 곳에만 건 보정/u)).toBeNull();
  });

  it("뺄 구간에 그림이 있으면 무엇이 막는지 적고 단추를 끄며, 빈 구간으로 맞추면 뺄 수 있다", () => {
    const applied = vi.fn();
    open(<Page applied={applied} start={[cut("a", 100, 500), image("ink", 650, 100), image("rough", 800, 50, { hidden: true }), cut("b", 1200, 400)]} />);
    press("여백 삭제 (당기기)");
    const apply = () => screen.getByRole<HTMLButtonElement>("button", { name: "여백 삭제 적용" });
    expect(apply().disabled).toBe(true);
    expect(screen.getByText("뺄 구간에 그림 2개가 있어요. 지우지 않으려고 멈췄어요.")).toBeDefined();
    expect(screen.getByText("그중 1개는 숨긴 것이라 캔버스에 보이지 않아요.")).toBeDefined();
    press("아래의 빈 구간으로 맞추기 (850~1200px)");
    expect(apply().disabled).toBe(false);
    press("여백 삭제 적용");
    expect(applied.mock.calls[0]![0]).toMatchObject({ size: { height: 1700 }, elements: [{ y: 100 }, { y: 650 }, { y: 800 }, { id: "b", y: 900 }] });
  });

  it("페이지를 자를 때 밖에 남은 그림이 막고 있으면, 보이지 않는 까닭과 볼 방법을 적는다", () => {
    open(<Page applied={vi.fn()} start={[cut("a", 100, 500), image("beside", 650, 100, { x: 730 }), image("left", 700, 60, { x: -320 }), image("ink", 900, 40)]} />);
    press("여백 삭제 (당기기)");
    expect(screen.getByText("뺄 구간에 그림 3개가 있어요. 지우지 않으려고 멈췄어요.")).toBeDefined();
    expect(screen.getByText("그중 2개는 페이지의 왼쪽이나 오른쪽 밖에 있어 보이지 않아요. 페이지를 옆으로 늘리면 볼 수 있어요.")).toBeDefined();
    expect(screen.queryByText(/숨긴 것이라/u)).toBeNull();
  });

  it("막고 있는 것이 모두 페이지 안에 있으면 페이지 밖이라는 말을 하지 않는다", () => {
    open(<Page applied={vi.fn()} start={[cut("a", 100, 500), image("ink", 700, 100, { x: 700 })]} />);
    press("여백 삭제 (당기기)");
    expect(screen.getByText("뺄 구간에 그림 1개가 있어요. 지우지 않으려고 멈췄어요.")).toBeDefined();
    expect(screen.queryByText(/페이지의 왼쪽이나 오른쪽 밖/u)).toBeNull();
  });

  it("고른 것의 위나 아래에 기준선을 맞춘다", () => {
    open(<Page applied={vi.fn()} selectedIds={["b"]} start={[cut("a", 100, 500), cut("b", 900, 400)]} />);
    press("고른 것 바로 아래로");
    expect(screen.getByRole<HTMLInputElement>("spinbutton", { name: "기준선 Y 좌표" }).value).toBe("1300");
    press("고른 것 바로 위로");
    expect(screen.getByRole<HTMLInputElement>("spinbutton", { name: "기준선 Y 좌표" }).value).toBe("900");
  });

  it("높이가 소수인 페이지에서도 정수로 적은 높이로 넣는다", () => {
    const applied = vi.fn();
    open(<Page applied={applied} canvasH={1460.37} start={[cut("b", 900, 536.37)]} />);
    expect(screen.getByText("1461px → 1761px")).toBeDefined();
    expect(screen.getByText("아래에 있는 것 1개가 300px 내려가고, 페이지는 1761px가 돼요.")).toBeDefined();
    press("여백 추가 적용");
    expect(applied.mock.calls[0]![0]).toMatchObject({ size: { height: 1761 } });
    expect(screen.getByText("1761px → 2061px")).toBeDefined();
  });

  it("높이의 한도를 넘으면 지금 넣을 수 있는 높이를 알리고 넣지 않는다", () => {
    open(<Page applied={vi.fn()} canvasH={29_900} start={[image("ink", 1000, 100)]} />);
    type("여백 변화량", "600");
    expect(screen.getByText("페이지는 30,000px까지 길어질 수 있어요. 지금은 100px까지 넣을 수 있어요.")).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "여백 추가 적용" }).disabled).toBe(true);
  });

  it("팀 댓글 핀은 높이가 바뀐 만큼 모두 어긋나므로, 몇 개를 확인해야 하는지 알린다", () => {
    open(<Page applied={vi.fn()} leftTeamPins={2} start={[cut("b", 900, 400)]} />);
    press("여백 추가 적용");
    const said = screen.getByRole("status").textContent;
    expect(said).toContain("팀 댓글 핀 2개는 페이지 높이가 바뀐 만큼 자리가 어긋났어요. 하나씩 확인하고 끌어 맞춰 주세요.");
    expect(said).not.toContain("제자리에 남았어요");
  });

  it("페이지만 한 그림은 색이 있는 자리를 잰 뒤에 움직인다", async () => {
    const applied = vi.fn();
    const start = [image("paint", 0, 2000, { x: 0, width: 720 }), cut("b", 900, 400)];
    const view = open(<Page applied={applied} start={start} />);
    const apply = () => screen.getByRole<HTMLButtonElement>("button", { name: "여백 추가 적용" });
    expect(apply().disabled).toBe(true);
    expect(screen.getByText("기준선에 걸친 그림에서 색이 있는 자리를 재고 있어요.")).toBeDefined();
    measured.inks = new Map([["/paint.png", { left: 0.1, top: 0.5, right: 0.9, bottom: 0.6 }]]);
    view.rerender(<Page applied={applied} start={start} selectedIds={[]} />);
    await waitFor(() => expect(apply().disabled).toBe(false));
    press("여백 추가 적용");
    expect(applied.mock.calls[0]![0].elements).toMatchObject([{ id: "paint", y: 300, height: 2000 }, { id: "b", y: 1200 }]);
  });

  it("접혀 있거나 가려진 동안에는 계산하지 않고, 연결되지 않았다는 옛 안내도 없다", () => {
    const view = render(<Page applied={vi.fn()} start={[cut("b", 900, 400)]} />);
    expect(view.container.textContent).not.toMatch(/→|연결되지 않|높이만 변경/u);
    expect(screen.queryByText(/내려가고, 페이지는/u)).toBeNull();
  });
});
