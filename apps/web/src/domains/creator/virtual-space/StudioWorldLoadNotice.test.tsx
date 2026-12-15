// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioWorldLoadNotice } from "./StudioWorldLoadNotice";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("../workspace/local-database-runtime", () => ({ resetFailedStudioLocalDatabaseOwnership: vi.fn(async () => undefined) }));
afterEach(cleanup);

describe("StudioWorldLoadNotice", () => {
  it("부팅 중에는 스테이지 스켈레톤과 '공간 불러오는 중' 문구를 보여준다", () => {
    const view = render(<StudioWorldLoadNotice error={null} onRetry={vi.fn()} />);
    expect(view.getByRole("status").textContent).toContain("공간 데이터 불러오는 중…");
    expect(view.container.querySelectorAll(".skeleton")).toHaveLength(4);
    expect(view.queryByRole("button")).toBeNull();
  });

  it("매니페스트 도착 뒤에는 '캐릭터 준비 중' 문구로 단계가 바뀐다", () => {
    const view = render(<StudioWorldLoadNotice error={null} onRetry={vi.fn()} stage="placing" />);
    expect(view.getByRole("status").textContent).toContain("캐릭터 준비 중…");
    expect(view.container.querySelectorAll(".skeleton")).toHaveLength(4);
  });

  it("저장 공간을 읽지 못하면 다시 불러오기 버튼을 보여주고 스켈레톤은 숨긴다", async () => {
    const onRetry = vi.fn();
    const view = render(<StudioWorldLoadNotice error="read" onRetry={onRetry} />);
    expect(view.getByRole("status").textContent).toContain("저장한 공간을 불러오지 못했어요.");
    expect(view.container.querySelectorAll(".skeleton")).toHaveLength(0);
    fireEvent.click(view.getByRole("button", { name: "다시 불러오기" }));
    await vi.waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1));
  });

  it("입장할 바닥이 없으면 안내만 보여주고 다시 시도 버튼은 없다", () => {
    const view = render(<StudioWorldLoadNotice error="floor" onRetry={vi.fn()} />);
    expect(view.getByRole("status").textContent).toContain("이 월드에는 안전하게 시작할 수 있는 바닥이 없어요.");
    expect(view.queryByRole("button")).toBeNull();
    expect(view.container.querySelectorAll(".skeleton")).toHaveLength(0);
  });
});
