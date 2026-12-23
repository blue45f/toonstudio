// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BetaOpenEventPage } from "./BetaOpenEventPage";

const session = {
  data: null,
  ready: false,
  status: "unauthenticated" as "authenticated" | "unauthenticated",
  update: async () => null,
};

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => session,
}));

afterEach(cleanup);

describe("BetaOpenEventPage 세션 판정 중 CTA", () => {
  it("세션 판정이 끝나기 전에는 회원가입 CTA 대신 확인 중 표시를 보여준다", () => {
    session.ready = false;
    session.status = "unauthenticated";
    render(
      <MemoryRouter>
        <BetaOpenEventPage />
      </MemoryRouter>,
    );
    // 판정 전에 가입 버튼이 노출되면 이미 로그인한 사용자에게 가입 모달이 뜬다. 할 일은 한 곳뿐이다.
    expect(screen.getAllByText(/로그인 상태 확인 중/).length).toBe(1);
    expect(screen.queryByRole("button", { name: /가입하고/ })).toBeNull();
  });

  it("판정 후 로그인 상태면 스튜디오 CTA를 보여준다", () => {
    session.ready = true;
    session.status = "authenticated";
    render(
      <MemoryRouter>
        <BetaOpenEventPage />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/로그인 상태 확인 중/)).toBeNull();
    expect(screen.getAllByRole("link", { name: /바로 시작하기/ })).toHaveLength(1);
  });
});

describe("BetaOpenEventPage 첫 화면", () => {
  it("장면 머리 하나와 채운 단추 하나, 큰 숫자 하나를 두고 빛 번짐 장식은 쓰지 않는다", () => {
    session.ready = true;
    session.status = "unauthenticated";
    const { container } = render(
      <MemoryRouter>
        <BetaOpenEventPage />
      </MemoryRouter>,
    );
    expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("베타 오픈");
    expect(container.querySelectorAll('.scene-action[data-tone="fill"]')).toHaveLength(1);
    expect(screen.getByRole("region", { name: "무료 기간" }).textContent).toContain("12개월까지 무료");
    // 색은 테마 토큰을 따른다. 원시 색과 번지는 빛은 마크업에 남기지 않는다.
    expect(container.innerHTML).not.toMatch(/oklch|glow|blur-/u);
    expect(container.innerHTML).not.toContain("hero-studio.webp");
  });
});
