// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsPage } from "./SettingsPage";
import { SiteExperienceFrame } from "@/shared/components/site-experience/SiteExperienceFrame";
import { EXPERIENCE_MODE_KEY } from "@/shared/components/site-experience/site-experience-policy";
import { useApp } from "@/shared/lib/store";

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

const INITIAL_APP_STATE = useApp.getState();
beforeEach(() => { window.localStorage.clear(); useApp.setState(INITIAL_APP_STATE, true); });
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
  it("한글 조합 중에는 이동하지 않고 조합을 마친 뒤 효과음 설정에 초점을 맞춘다", async () => {
    renderSettings("/settings?project=keep&view=overview");
    const input = screen.getByRole<HTMLInputElement>("searchbox", { name: "설정 검색" });
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "효과음" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=overview");
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(document.activeElement?.id).toBe("settings-sound"));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=display");
    expect(document.getElementById("display-audio-panel")?.hidden).toBe(false);
    expect(input.value).toBe("");
  });

  it("검색 결과는 방향키와 Home, End로 탐색하고 Escape로 입력칸에 돌아온다", () => {
    renderSettings();
    const input = screen.getByRole<HTMLInputElement>("searchbox", { name: "설정 검색" });
    fireEvent.change(input, { target: { value: "소리" } });
    const results = within(screen.getByRole("list", { name: "설정 검색 결과" })).getAllByRole("button");
    const first = results[0];
    const last = results.at(-1);
    if (!first || !last || first === last) throw new Error("검색 결과 두 개 이상이 필요합니다.");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "End" });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Home" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Escape" });
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("");
    expect(screen.queryByRole("list", { name: "설정 검색 결과" })).toBeNull();
    expect(screen.getByTestId("location").textContent).toBe("/settings?view=display");
  });

  it("띄어쓰기와 전각 문자를 정규화하고 프로필 편집과 웹 구독 안내로 연결한다", () => {
    renderSettings();
    const input = screen.getByRole<HTMLInputElement>("searchbox", { name: "설정 검색" });
    fireEvent.change(input, { target: { value: "웹구독 ＡＰＩ" } });
    expect(screen.getByRole("link", { name: /웹 구독과 API 요금 안내/u }).getAttribute("href"))
      .toBe("/settings/integrations?view=guide");
    fireEvent.change(input, { target: { value: "프로필편집" } });
    expect(screen.getByRole("link", { name: /공개 프로필 편집/u }).getAttribute("href")).toBe("/me?tab=profile");
  });

  it("직접 주소와 검색은 기록 정리 안내, 탈퇴 안내에만 초점을 두고 실행하지 않는다", async () => {
    useApp.setState({ recentSearches: ["그림"] });
    renderSettings("/settings?project=keep#settings-history");
    await waitFor(() => expect(document.activeElement?.id).toBe("settings-history"));
    expect(screen.getByRole("button", { name: /기록 정리와 초기화/u }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=data");
    expect(useApp.getState().recentSearches).toEqual(["그림"]);
    const input = screen.getByRole<HTMLInputElement>("searchbox", { name: "설정 검색" });
    fireEvent.change(input, { target: { value: "계정 삭제" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(document.activeElement?.id).toBe("settings-account-delete"));
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "계정 탈퇴 안내" }));
    expect(screen.queryByTestId("account-merge")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useApp.getState().recentSearches).toEqual(["그림"]);
  });

  it("세로 방향키는 설정 탭만 바꾸고 작업 문맥을 보존한다", () => {
    renderSettings("/settings?project=keep&view=display");
    const first = screen.getByRole("tab", { name: "화면·음성" });
    fireEvent.keyDown(first, { key: "ArrowUp" });
    const account = screen.getByRole("tab", { name: "계정" });
    expect(document.activeElement).toBe(account);
    expect(account.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(account, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=display");
  });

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

  it("머리말은 제목(설정)을 되풀이하는 윗줄 없이 제목 하나로 시작한다", () => {
    renderSettings();
    const title = screen.getByRole("heading", { level: 1, name: "설정" });
    expect(title.previousElementSibling).toBeNull();
    expect(title.parentElement?.querySelector(".eyebrow")).toBeNull();
  });

  it("없는 단어를 검색하면 빈 결과 안내를 보여 준다", () => {
    renderSettings();
    fireEvent.change(screen.getByLabelText("설정 검색"), { target: { value: "없는설정단어" } });
    expect(screen.getByText(/찾는 설정이 없어요/)).toBeTruthy();
  });

  it("데이터 초기화 범위를 지금(실제 개수)·초기화 뒤(0) 두 컷으로 보이고 확인 단계는 그대로 둔다", () => {
    useApp.setState({ ratings: { a: 4, b: 3 }, subscriptions: { a: true, b: false }, recentlyViewed: ["a"], recentSearches: ["검색어"] });
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: "내 데이터" }));
    // 기록 정리·초기화는 접힌 고급 그룹에 있다. 파괴적 동작과 그 범위 도식은 같은 그룹에서 함께 열린다.
    const disclosure = screen.getByRole("button", { name: /기록 정리와 초기화/u });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("figure", { name: "지금 → 초기화 뒤" })).toBeNull();
    expect(screen.queryByRole("button", { name: "정말 초기화" })).toBeNull();

    fireEvent.click(disclosure);
    expect(disclosure.getAttribute("aria-expanded")).toBe("true");
    const groupId = disclosure.getAttribute("aria-controls");
    const group = groupId ? document.getElementById(groupId) : null;
    expect(group).not.toBeNull();
    if (!group) return;
    // 경고 문장("되돌릴 수 없어요")과 확인 단계는 그대로다.
    expect(within(group).getByText(/되돌릴 수 없어요/)).toBeTruthy();
    expect(within(group).getByRole("button", { name: "정말 초기화" })).toBeTruthy();
    // 지워지는 여섯 갈래 — 앞 컷은 실제 개수, 뒤 컷은 0.
    const figure = within(group).getByRole("figure", { name: "지금 → 초기화 뒤" });
    const [before, after] = [...figure.querySelectorAll(".ps-pair__panel")] as HTMLElement[];
    const cell = (panel: HTMLElement, name: string) => within(panel).getByText(name).closest("li")!;
    for (const name of ["별점", "리뷰", "읽음 상태", "구독", "컬렉션", "최근 기록"]) {
      expect(cell(after!, name).querySelector(".sv-reset__count")!.textContent).toBe("0");
    }
    expect(cell(before!, "별점").querySelector(".sv-reset__count")!.textContent).toBe("2");
    expect(cell(before!, "구독").querySelector(".sv-reset__count")!.textContent).toBe("1");
    expect(cell(before!, "최근 기록").querySelector(".sv-reset__count")!.textContent).toBe("2");
    expect(cell(before!, "별점").hasAttribute("data-filled")).toBe(true);
    expect(cell(before!, "리뷰").hasAttribute("data-filled")).toBe(false);
    // 남는 것(환경설정·연령 확인·계정)은 두 컷 모두 자물쇠 줄에 그대로 있다.
    for (const panel of [before!, after!]) {
      expect(within(panel).getByText("테마·언어·알림 · 연령 확인 · 계정 정보")).toBeTruthy();
    }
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
