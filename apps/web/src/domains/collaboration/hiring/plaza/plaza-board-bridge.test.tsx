// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { validateCollaborationInput } from "../../../../../../../packages/core/src/collaboration";
import { useI18n } from "@/shared/lib/i18n";

import { PlazaBoardBridgeStrip } from "./PlazaBoardBridgeStrip";
import { PlazaPostDetail } from "./PlazaPostDetail";
import { fakePost } from "./plaza-shell.test-fixtures";
import { buildFormalCollaborationPayload, mapPlazaRoleToCollaborationRole, usePlazaBoardBridge } from "./use-plaza-board-bridge";

const listMock = vi.hoisted(() => vi.fn());
vi.mock("@/platform/collaboration-client", () => ({ collaborationClient: { list: listMock, create: vi.fn() } }));

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("구인 광장 ↔ 정식 구인 게시판 채용 브리지", () => {
  it("광장 직군 코드를 정식 구인 공고 규격으로 변환하고 validateCollaborationInput 검증을 통과한다", () => {
    expect(mapPlazaRoleToCollaborationRole("001.003")).toBe("ink");
    expect(mapPlazaRoleToCollaborationRole("001.004")).toBe("flat");
    expect(mapPlazaRoleToCollaborationRole("001.005")).toBe("color");
    expect(mapPlazaRoleToCollaborationRole("001.021")).toBe("model3d");
    expect(mapPlazaRoleToCollaborationRole("001.012")).toBe("lettering");

    const payload = buildFormalCollaborationPayload({
      title: "주간 판타지 선화 대타",
      roleCode: "001.003",
      genre: "modern-fantasy",
      budgetPerCutKrw: 18000,
      urgent: true,
      workMode: "remote",
    });
    const validated = validateCollaborationInput(payload);
    expect(validated.error).toBeUndefined();
    expect(validated.value?.role).toBe("ink");
    expect(validated.value?.details.budgetMin).toBe(18000);
  });

  it("정식 공고가 연결된 모집 상세에서 정식 공고 열기·지원과 면접실 링크를 노출한다", () => {
    render(
      <MemoryRouter>
        <PlazaPostDetail
          post={{ ...fakePost({ mine: false }), collaborationPostId: "post-uuid-1" }}
          people={[]}
          actor={{ userId: "u-1", displayName: "하린" }}
          self={{ visible: false, roleCode: null, availability: null, tools: [], cutRateKrw: undefined }}
          primaryId={null}
          assignedToMe={[]}
          onBack={() => undefined}
          onTalkAboutPost={() => undefined}
          onCurrentStepChange={() => undefined}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("정식 공고 연결됨")).toBeTruthy();
    expect(screen.getByRole("link", { name: "정식 공고 열기·지원" }).getAttribute("href")).toBe("/collaborate/post-uuid-1");
    expect(screen.getByRole("link", { name: "면접·회의실 열기" }).getAttribute("href")).toBe("/team/recruiting?panel=rooms");
  });

  it("영어 모드에서 PlazaBoardBridgeStrip 크롬에 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <PlazaBoardBridgeStrip posts={[]} status="ready" onRetry={() => undefined} />
      </MemoryRouter>,
    );
    const strip = screen.getByTestId("plaza-board-bridge-strip");
    expect(strip.querySelector("h1, h2, h3")).toBeNull();
    expect(strip.textContent ?? "").not.toMatch(/[가-힣]|Invite|초대/u);
  });

  it("불러오지 않았으면(조회 안 함·불러오는 중) 띠를 그리지 않고, '아직 없어요'는 실제로 불러온 빈 목록에서만 말한다", () => {
    const { rerender } = render(
      <MemoryRouter>
        <PlazaBoardBridgeStrip posts={[]} status="idle" onRetry={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("plaza-board-bridge-strip")).toBeNull();
    rerender(
      <MemoryRouter>
        <PlazaBoardBridgeStrip posts={[]} status="loading" onRetry={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("plaza-board-bridge-strip")).toBeNull();
    rerender(
      <MemoryRouter>
        <PlazaBoardBridgeStrip posts={[]} status="ready" onRetry={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.getByText("게시판에 열린 공고가 아직 없어요")).toBeTruthy();
    // 새 공고 쓰기는 머리 카드의 [공고 올리기] 하나로 간다(같은 뜻의 두 번째 진입 없음).
    expect(document.querySelector('a[href="/collaborate/new"]')).toBeNull();
  });

  it("실패는 '불러오지 못했어요 · 다시 시도'로 보이고, 다시 시도를 누르면 부른 쪽에 알린다", () => {
    const onRetry = vi.fn();
    render(
      <MemoryRouter>
        <PlazaBoardBridgeStrip posts={[]} status="error" onRetry={onRetry} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert").textContent).toContain("게시판 공고를 불러오지 못했어요");
    expect(screen.queryByText("게시판에 열린 공고가 아직 없어요")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("훅: 꺼져 있으면 idle(조회 0), 거절되면 error, 다시 시도 뒤 성공하면 ready + 빈 목록", async () => {
    listMock.mockReset();
    const { result, rerender } = renderHook(({ on }) => usePlazaBoardBridge(on), { initialProps: { on: false } });
    expect(result.current.status).toBe("idle");
    expect(listMock).not.toHaveBeenCalled();

    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    listMock.mockRejectedValueOnce(new Error("503"));
    rerender({ on: true });
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("error"), { timeout: 5000 });
    expect(result.current.loaded).toBe(false);

    listMock.mockResolvedValueOnce({ items: [] });
    act(() => result.current.reload());
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"), { timeout: 5000 });
    expect(result.current.posts).toHaveLength(0);
    expect(listMock).toHaveBeenCalledTimes(2);
  });
});
