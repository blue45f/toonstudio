// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationLtiPanel } from "./EducationLtiPanel";

const { fetchEducationLtiPlatforms, registerEducationLtiPlatform, deleteEducationLtiPlatform, koOnly } =
  vi.hoisted(() => ({
    fetchEducationLtiPlatforms: vi.fn(),
    registerEducationLtiPlatform: vi.fn(),
    deleteEducationLtiPlatform: vi.fn(),
    koOnly: (ko: string) => ko,
  }));

vi.mock("@/platform/education-client", () => ({
  fetchEducationLtiPlatforms,
  registerEducationLtiPlatform,
  deleteEducationLtiPlatform,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  // 실제 useBilingual처럼 호출마다 같은 함수를 돌려줘야 한다.
  // 매번 새 함수를 돌려주면 bt가 렌더마다 바뀌어 mount effect가 계속 다시 돈다.
  useBilingual: () => koOnly,
}));

const PLATFORM = {
  id: "platform-1",
  institutionId: "institution-1",
  name: "우리 대학 Canvas",
  issuer: "https://canvas.example.edu",
  clientId: "toonstudio-lti-client",
  deploymentId: "deployment-1",
  status: "active",
  learnerAgeAttested: true,
  learnerAgeAttestedAt: "2026-12-02T00:00:00.000Z",
  createdBy: "owner-1",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
  toolBaseUrl: "https://toonstudio-api.example",
  loginUrl: "https://toonstudio-api.example/api/education/lti/platforms/platform-1/login",
  launchUrl: "https://toonstudio-api.example/api/education/lti/launch",
  jwksUrl: "https://toonstudio-api.example/api/education/lti/jwks",
  redirectUri: "https://toonstudio-api.example/api/education/lti/launch",
};

describe("EducationLtiPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchEducationLtiPlatforms.mockResolvedValue({ platforms: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("등록된 플랫폼이 없을 때 빈 상태를 보여준다", async () => {
    render(<EducationLtiPanel institutionId="institution-1" />);
    await waitFor(() => {
      expect(screen.getByText("아직 등록된 LMS 플랫폼이 없어요.")).not.toBeNull();
    });
    expect(fetchEducationLtiPlatforms).toHaveBeenCalledWith("institution-1");
  });

  it("플랫폼을 등록하면 도구 주소를 보여준다", async () => {
    fetchEducationLtiPlatforms.mockResolvedValue({ platforms: [] });
    registerEducationLtiPlatform.mockResolvedValue({ platform: PLATFORM });
    render(<EducationLtiPanel institutionId="institution-1" />);
    await waitFor(() => {
      expect(screen.getByText("아직 등록된 LMS 플랫폼이 없어요.")).not.toBeNull();
    });

    fireEvent.change(screen.getByLabelText("플랫폼 이름"), { target: { value: "우리 대학 Canvas" } });
    fireEvent.change(screen.getByLabelText("발급자 (issuer)"), { target: { value: "https://canvas.example.edu" } });
    fireEvent.change(screen.getByLabelText("클라이언트 ID"), { target: { value: "toonstudio-lti-client" } });
    fireEvent.change(screen.getByLabelText("로그인 주소 (auth login URL)"), {
      target: { value: "https://canvas.example.edu/api/lti/authorize_redirect" },
    });
    fireEvent.change(screen.getByLabelText("토큰 주소 (auth token URL)"), {
      target: { value: "https://canvas.example.edu/login/oauth2/token" },
    });
    fireEvent.change(screen.getByLabelText("키 주소 (JWKS URL)"), {
      target: { value: "https://canvas.example.edu/api/lti/security/jwks" },
    });
    fireEvent.change(screen.getByLabelText("배포 ID (deployment ID)"), { target: { value: "deployment-1" } });
    fireEvent.click(screen.getByRole("button", { name: "LMS 플랫폼 등록" }));

    await waitFor(() => {
      expect(registerEducationLtiPlatform).toHaveBeenCalledWith("institution-1", {
        name: "우리 대학 Canvas",
        issuer: "https://canvas.example.edu",
        clientId: "toonstudio-lti-client",
        authLoginUrl: "https://canvas.example.edu/api/lti/authorize_redirect",
        authTokenUrl: "https://canvas.example.edu/login/oauth2/token",
        keySetUrl: "https://canvas.example.edu/api/lti/security/jwks",
        deploymentId: "deployment-1",
        learnerAgeAttested: false,
      });
      expect(screen.getByText("우리 대학 Canvas")).not.toBeNull();
      expect(
        screen.getAllByText("https://toonstudio-api.example/api/education/lti/launch"),
      ).toHaveLength(2);
    });
  });

  it("플랫폼을 삭제하면 목록에서 사라진다", async () => {
    fetchEducationLtiPlatforms.mockResolvedValue({ platforms: [PLATFORM] });
    deleteEducationLtiPlatform.mockResolvedValue({ deleted: true });
    render(<EducationLtiPanel institutionId="institution-1" />);
    await waitFor(() => {
      expect(screen.getByText("우리 대학 Canvas")).not.toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    await waitFor(() => {
      expect(deleteEducationLtiPlatform).toHaveBeenCalledWith("platform-1");
      expect(screen.queryByText("우리 대학 Canvas")).toBeNull();
    });
  });
});
