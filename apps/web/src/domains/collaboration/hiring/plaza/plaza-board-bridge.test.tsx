// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { validateCollaborationInput } from "../../../../../../../packages/core/src/collaboration";
import { useI18n } from "@/shared/lib/i18n";

import { PlazaBoardBridgeStrip } from "./PlazaBoardBridgeStrip";
import { PlazaPostDetail } from "./PlazaPostDetail";
import { fakePost } from "./plaza-shell.test-fixtures";
import { buildFormalCollaborationPayload, mapPlazaRoleToCollaborationRole } from "./use-plaza-board-bridge";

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
        <PlazaBoardBridgeStrip posts={[]} loaded />
      </MemoryRouter>,
    );
    const strip = screen.getByTestId("plaza-board-bridge-strip");
    expect(strip.querySelector("h1, h2, h3")).toBeNull();
    expect(strip.textContent ?? "").not.toMatch(/[가-힣]|Invite|초대/u);
  });
});
