// @vitest-environment jsdom
import { StrictMode, type ReactNode } from "react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCampusPaletteSave } from "@/shared/components/spatial-campus/campus-palette-context";
import { campusBinding } from "@/shared/lib/spatial-campus/campus-bindings";
import { SpatialCampusFrame } from "./SpatialCampusFrame";

const actor = vi.hoisted(() => ({ id: "user-A" }));
const palette = vi.hoisted(() => ({ save: vi.fn(), commit: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: { user: { id: actor.id } }, ready: true }),
}));
vi.mock("@/shared/components/workspace/WorkspaceTaskFrame", () => ({
  WorkspaceTaskFrame: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("./campus-palette-adapter", () => ({ saveCampusPaletteToStudio: palette.save }));

function SavePalette({ settled }: { settled: (value: unknown) => void }) {
  const save = useCampusPaletteSave();
  const navigate = useNavigate();
  return <>
    <button type="button" disabled={!save} onClick={() => {
      if (save) void save(["#123456"]).then(settled, settled);
    }}>팔레트 저장</button>
    <button type="button" onClick={() => navigate("/fortune?content=dream")}>경로 변경</button>
  </>;
}

function Fixture({ settled }: { settled: (value: unknown) => void }) {
  return <MemoryRouter initialEntries={["/fortune"]}>
    <SpatialCampusFrame binding={campusBinding("experience-fortune", "/fortune")} route={null}>
      <SavePalette settled={settled} />
    </SpatialCampusFrame>
  </MemoryRouter>;
}

beforeEach(() => {
  actor.id = "user-A";
  palette.commit.mockReset();
  palette.save.mockReset().mockImplementation(async (colors: readonly string[], assertCurrent: () => void) => {
    assertCurrent();
    palette.commit(colors);
    return { paletteId: "saved-palette", colorCount: colors.length, authority: "studio-sqlite" };
  });
});
afterEach(cleanup);

describe("팔레트 저장의 사용자 의도와 지연 로딩 범위", () => {
  it("버튼을 누른 뒤 현재 범위에만 저장하고 영수증을 돌려준다", async () => {
    const settled = vi.fn();
    render(<Fixture settled={settled} />);
    expect(palette.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "팔레트 저장" }));
    await waitFor(() => expect(settled).toHaveBeenCalledWith({
      paletteId: "saved-palette", colorCount: 1, authority: "studio-sqlite",
    }));
    expect(palette.commit).toHaveBeenCalledExactlyOnceWith(["#123456"]);
  });

  it("모듈을 기다리는 동안 실제 언마운트되면 저장을 거절한다", async () => {
    const settled = vi.fn();
    const view = render(<Fixture settled={settled} />);
    fireEvent.click(screen.getByRole("button", { name: "팔레트 저장" }));
    view.unmount();
    await waitFor(() => expect(settled).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" })));
    expect(palette.commit).not.toHaveBeenCalled();
  });

  it("StrictMode의 effect 재실행 뒤 현재 수명에서는 정상 저장한다", async () => {
    const settled = vi.fn();
    render(<StrictMode><Fixture settled={settled} /></StrictMode>);
    fireEvent.click(screen.getByRole("button", { name: "팔레트 저장" }));
    await waitFor(() => expect(settled).toHaveBeenCalledWith({
      paletteId: "saved-palette", colorCount: 1, authority: "studio-sqlite",
    }));
    expect(palette.commit).toHaveBeenCalledExactlyOnceWith(["#123456"]);
  });

  it.each(["계정", "경로"] as const)("모듈을 기다리는 동안 %s이 바뀌면 저장을 거절한다", async (change) => {
    const settled = vi.fn();
    const view = render(<Fixture settled={settled} />);
    fireEvent.click(screen.getByRole("button", { name: "팔레트 저장" }));
    if (change === "계정") {
      actor.id = "user-B";
      view.rerender(<Fixture settled={settled} />);
    } else {
      fireEvent.click(screen.getByRole("button", { name: "경로 변경" }));
    }
    await waitFor(() => expect(settled).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" })));
    expect(palette.commit).not.toHaveBeenCalled();
  });
});
