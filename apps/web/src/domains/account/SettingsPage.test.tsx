// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsPage } from "./SettingsPage";
import { SiteExperienceFrame } from "@/shared/components/site-experience/SiteExperienceFrame";
import { EXPERIENCE_MODE_KEY } from "@/shared/components/site-experience/site-experience-policy";

vi.mock("@/platform/me-client", () => ({
  getMyProfile: vi.fn(async () => { throw new Error("offline"); }),
  updateMyProfile: vi.fn(async () => { throw new Error("offline"); }),
}));
vi.mock("@/shared/components/appearance/AppearanceSettings", () => ({ AppearanceSettings: () => <div data-testid="appearance" /> }));
vi.mock("@/shared/components/RegionalPreferences", () => ({ RegionalPreferences: () => <div data-testid="regional" /> }));
vi.mock("@/shared/voice", () => ({ VoiceGuideSettingsSection: () => <section aria-label="음성 안내 설정" /> }));
vi.mock("@/shared/ambient", () => ({ AmbientSettingsSection: () => <section aria-label="앰비언트 설정" /> }));
vi.mock("./ConnectedAccountsSettings", () => ({ ConnectedAccountsSettings: () => <div data-testid="connected-accounts" /> }));
vi.mock("./AccountMergeSettings", () => ({ AccountMergeSettings: () => <div data-testid="account-merge"><input aria-label="계정 통합 초안" defaultValue="" /></div> }));
vi.mock("./DeleteAccountSection", () => ({ DeleteAccountSection: () => <div data-testid="delete-account" /> }));
vi.mock("./LibraryBackupImport", () => ({ LibraryBackupImport: () => <div data-testid="backup-import" /> }));

function LocationProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return <><output data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</output><button onClick={() => navigate(-1)}>검증용 뒤로</button><button onClick={() => navigate(1)}>검증용 앞으로</button></>;
}

function renderSettings(entry = "/settings?view=display") {
  return render(<MemoryRouter initialEntries={[entry]}><SettingsPage /><LocationProbe /></MemoryRouter>);
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

function GuestAppearanceJourney({ entry = "/settings" }: { entry?: string }) {
  return <MemoryRouter initialEntries={[entry]}><Routes>
    <Route path="/settings" element={<SiteExperienceFrame enabled={false}><SettingsPage /><Link to="/">검증용 홈</Link></SiteExperienceFrame>} />
    <Route path="/" element={<SiteExperienceFrame enabled><p>홈</p><Link to="/settings">검증용 설정</Link></SiteExperienceFrame>} />
  </Routes></MemoryRouter>;
}

describe("게스트 사이트 배경 설정", () => {
  it("작업 셸에서 선택하고 홈 방문·새로고침 뒤에도 유지하며 Studio 배경은 만들지 않는다", () => {
    const first = render(<GuestAppearanceJourney />);
    expect(screen.getByRole("radio", { name: "차분하게" }).getAttribute("aria-checked")).toBe("true");
    expect(first.container.querySelector("[data-site-experience], .site-experience-ambient")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "화려하게" }));
    expect(screen.getByRole("radio", { name: "화려하게" }).getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(EXPERIENCE_MODE_KEY)).toBe("vivid");
    expect(first.container.querySelector("[data-site-experience], .site-experience-ambient")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "검증용 홈" }));
    expect(first.container.querySelector('[data-site-experience="vivid"]')).not.toBeNull();
    first.unmount();
    const refreshed = render(<GuestAppearanceJourney entry="/" />);
    expect(refreshed.container.querySelector('[data-site-experience="vivid"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "검증용 설정" }));
    expect(screen.getByRole("radio", { name: "화려하게" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "차분하게" }));
    fireEvent.click(screen.getByRole("link", { name: "검증용 홈" }));
    expect(refreshed.container.querySelector('[data-site-experience="calm"]')).not.toBeNull();
    expect(localStorage.getItem(EXPERIENCE_MODE_KEY)).toBe("calm");
  });

  it("사이트 컨텍스트가 활성인 설정에서는 선택을 즉시 화면에 반영한다", () => {
    const result = render(<MemoryRouter><SiteExperienceFrame enabled><SettingsPage /></SiteExperienceFrame></MemoryRouter>);
    fireEvent.click(screen.getByRole("radio", { name: "화려하게" }));
    expect(result.container.querySelector('[data-site-experience="vivid"]')).not.toBeNull();
    expect(localStorage.getItem(EXPERIENCE_MODE_KEY)).toBe("vivid");
  });
});

describe("설정 화면 탭", () => {
  it("목록(?view=overview)에서 처음 연 계정 초안도 목록 왕복과 Back·Forward 중 같은 입력 DOM을 유지한다", () => {
    renderSettings("/settings?project=keep&view=overview");
    fireEvent.click(within(screen.getByRole("navigation", { name: "바꾸려는 설정 선택" })).getByRole("link", { name: "계정" }));
    fireEvent.click(screen.getByRole("button", { name: /연동 계정·계정 병합/ }));
    const draft = screen.getByLabelText("계정 통합 초안");
    fireEvent.change(draft, { target: { value: "first-visit-draft-placeholder" } });
    fireEvent.click(screen.getByRole("link", { name: "설정 목록으로" }));
    expect(screen.getByLabelText("계정 통합 초안")).toBe(draft);
    expect(draft.closest("[hidden]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검증용 뒤로" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=account");
    expect(screen.getByLabelText("계정 통합 초안")).toBe(draft);
    expect(draft.closest("[hidden]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검증용 앞으로" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=overview");
    expect(screen.getByLabelText("계정 통합 초안")).toBe(draft);
    fireEvent.click(within(screen.getByRole("navigation", { name: "바꾸려는 설정 선택" })).getByRole("link", { name: "계정" }));
    expect(screen.getByLabelText("계정 통합 초안")).toBe(draft);
    expect(draft).toHaveProperty("value", "first-visit-draft-placeholder");
  });
  it("설정 목록으로 왕복해도 방문한 계정 폼의 미저장 입력 DOM을 보존한다", () => {
    renderSettings("/settings?view=account");
    fireEvent.click(screen.getByRole("button", { name: /연동 계정·계정 병합/ }));
    const draft = screen.getByLabelText("계정 통합 초안");
    fireEvent.change(draft, { target: { value: "draft-code-placeholder" } });
    fireEvent.click(screen.getByRole("link", { name: "설정 목록으로" }));
    expect(screen.queryByRole("tablist")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "계정" }));
    expect(screen.getByLabelText("계정 통합 초안")).toBe(draft);
    expect(draft).toHaveProperty("value", "draft-code-placeholder");
  });
  it("다른 영역에서 기본 화면·음성 탭을 골라도 목록으로 돌아가지 않는다", () => {
    renderSettings("/settings?project=keep&view=region");
    fireEvent.click(screen.getByRole("tab", { name: "화면·음성" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=display");
    expect(screen.getByRole("tablist")).toBeTruthy();
    expect(screen.getByTestId("appearance")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("설정 검색"), { target: { value: "음성" } });
    fireEvent.click(screen.getByRole("button", { name: /음성 안내/ }));
    expect(screen.getByTestId("location").textContent).toContain("view=display");
    expect(screen.getByTestId("appearance")).toBeTruthy();
  });
  it("설정 첫 화면(/settings)은 overview 관문 없이 다섯 탭과 설정 컨트롤을 즉시 표시하고 '설정 목록으로'에서 다섯 목적지 목록을 연다", () => {
    renderSettings("/settings?project=keep");
    expect(screen.getByRole("tablist")).toBeTruthy();
    expect(screen.getByTestId("appearance").closest("[hidden]")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "설정 목록으로" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=overview");
    const areas = screen.getByRole("navigation", { name: "바꾸려는 설정 선택" });
    expect(within(areas).getAllByRole("link")).toHaveLength(5);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByTestId("appearance").closest("[hidden]")).not.toBeNull();
    fireEvent.click(within(areas).getByRole("link", { name: "내 데이터" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=data");
    expect(screen.getByRole("heading", { name: "내 데이터" })).toBeTruthy();
  });
  it("설정을 화면·지역·연령·데이터·계정 다섯 탭으로 나누고 선택한 주소에서는 화면·음성만 보여 준다", () => {
    renderSettings();
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(5);
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(["화면·음성", "지역·필터", "연령 확인", "내 데이터", "계정"]);
    expect(screen.getByRole("tab", { name: "화면·음성" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("appearance")).toBeTruthy();
    // 아직 열지 않은 탭의 내용은 그리지 않는다.
    expect(screen.queryByRole("heading", { name: "내 데이터" })).toBeNull();
  });

  it("탭을 고르면 주소(?view=)에 남고, 기존 섹션 앵커는 해당 탭을 연다", async () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: "내 데이터" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?view=data");
    expect(screen.getByRole("heading", { name: "내 데이터" })).toBeTruthy();
    expect(screen.getByTestId("backup-import")).toBeTruthy();
    cleanup();

    renderSettings("/settings#account-security");
    await waitFor(() => expect(screen.getByRole("tab", { name: "계정" }).getAttribute("aria-selected")).toBe("true"));
    const panel = screen.getByRole("tabpanel");
    // 탈퇴도 계정 목적지(설정 계정 탭)에 모여 있다 — /me 프로필 편집과 분리된 자리. 일상 구역이라 접지 않는다.
    expect(within(panel).getByTestId("delete-account")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: /내 정보/u }).getAttribute("href")).toBe("/me");
    // 연동 계정·계정 병합은 드물게 쓰는 설정이라 접힌 고급 그룹에 두고, 열기 전에는 그리지 않는다.
    // 섹션 앵커(#account-security)는 탭만 열 뿐 그룹을 자동으로 펴지 않는다(settings-surface-tiers 계약).
    const disclosure = within(panel).getByRole("button", { name: /연동 계정·계정 병합/u });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    expect(within(panel).queryByTestId("connected-accounts")).toBeNull();
    expect(within(panel).queryByTestId("account-merge")).toBeNull();
    // 접힌 그룹도 설정을 없애지 않는다 — 펼치면 연동 계정과 병합이 이 탭 안에서 그대로 열린다.
    fireEvent.click(disclosure);
    expect(disclosure.getAttribute("aria-expanded")).toBe("true");
    expect(within(panel).getByTestId("connected-accounts")).toBeTruthy();
    expect(within(panel).getByTestId("account-merge")).toBeTruthy();
  });

  it("연령 확인은 내 데이터와 분리된 전용 탭에서 열린다", () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: "연령 확인" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?view=age");
    expect(screen.getByRole("heading", { name: "연령 확인" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "내 데이터" })).toBeNull();
  });

  it("관련 설정 화면(멤버십·AI·API 키·연동·알림·직군)은 접힌 목록에서 계속 찾을 수 있다", () => {
    renderSettings();
    const related = document.querySelector("details[data-related-settings]") as HTMLDetailsElement;
    expect(related.open).toBe(false);
    const hrefs = within(related).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/membership", "/settings/ai", "/settings/api-keys", "/settings/integrations", "/settings/notifications", "/settings/role"]));
  });
});

describe("설정 검색", () => {
  it("검색어로 다른 설정 화면을 찾을 수 있다", () => {
    renderSettings();
    fireEvent.change(screen.getByLabelText("설정 검색"), { target: { value: "알림" } });
    const results = screen.getByRole("list", { name: "설정 검색 결과" });
    const link = within(results).getByRole("link", { name: /알림 설정/ });
    expect(link.getAttribute("href")).toBe("/settings/notifications");
  });

  it("섹션 결과를 누르면 해당 탭이 열리고 검색어가 비워진다", async () => {
    renderSettings();
    fireEvent.change(screen.getByLabelText("설정 검색"), { target: { value: "백업" } });
    fireEvent.click(screen.getByRole("button", { name: /내 데이터, 백업, 초기화/ }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/settings?view=data"));
    expect((screen.getByLabelText("설정 검색") as HTMLInputElement).value).toBe("");
  });

  it("없는 단어를 검색하면 빈 결과 안내를 보여 준다", () => {
    renderSettings();
    fireEvent.change(screen.getByLabelText("설정 검색"), { target: { value: "없는설정단어" } });
    expect(screen.getByText(/찾는 설정이 없어요/)).toBeTruthy();
  });

  it("데이터 초기화 범위가 서재 활동 데이터뿐임을 고지한다", () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: "내 데이터" }));
    // 기록 정리·초기화는 접힌 고급 그룹에 있다. 파괴적 동작과 그 범위 고지는 같은 그룹에서 함께 열린다.
    const disclosure = screen.getByRole("button", { name: /기록 정리와 초기화/u });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(/초기화 범위는 서재 활동 데이터/)).toBeNull();
    expect(screen.queryByRole("button", { name: "정말 초기화" })).toBeNull();

    fireEvent.click(disclosure);
    expect(disclosure.getAttribute("aria-expanded")).toBe("true");
    const groupId = disclosure.getAttribute("aria-controls");
    const group = groupId ? document.getElementById(groupId) : null;
    expect(group).not.toBeNull();
    if (!group) return;
    expect(within(group).getByText(/초기화 범위는 서재 활동 데이터/)).toBeTruthy();
    expect(within(group).getByText(/환경설정과 연령 확인 상태, 계정 정보는 그대로 남아요/)).toBeTruthy();
    expect(within(group).getByRole("button", { name: "정말 초기화" })).toBeTruthy();
  });

  it("기본 화면·음성 탭은 보조 소리·성능 패널을 접어 첫 화면 길이를 줄이고, 검색이나 클릭으로 즉시 펼친다", () => {
    const { container } = renderSettings();
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    const audioToggle = screen.getByRole("button", { name: /소리 · 읽어주기 설정/u });
    const engineToggle = screen.getByRole("button", { name: /성능 · 고속 캔버스 가속/u });
    expect(audioToggle.getAttribute("aria-expanded")).toBe("false");
    expect(engineToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("region", { name: "음성 안내 설정" })).toBeNull();

    fireEvent.change(screen.getByLabelText("설정 검색"), { target: { value: "음성" } });
    fireEvent.click(screen.getByRole("button", { name: /음성 안내/u }));
    expect(audioToggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("region", { name: "음성 안내 설정" })).toBeTruthy();
  });

  it("전체 보기 토글로 다섯 설정 영역을 한 화면에 펼치고, 탭 선택 또는 탭으로 보기로 복귀한다", () => {
    renderSettings();
    const viewAll = screen.getByTestId("settings-view-all-toggle");
    expect(viewAll.getAttribute("aria-pressed")).toBe("false");
    expect(viewAll.className).toContain("min-h-11");
    expect(screen.queryByRole("heading", { name: "내 데이터" })).toBeNull();

    fireEvent.click(viewAll);
    expect(viewAll.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "내 데이터" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "연령 확인" })).toBeTruthy();
    expect(screen.getByTestId("delete-account")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "계정" }));
    expect(viewAll.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("delete-account").closest("[hidden]")).toBeNull();
    expect(screen.queryByRole("heading", { name: "내 데이터" })).toBeNull();
  });
});
