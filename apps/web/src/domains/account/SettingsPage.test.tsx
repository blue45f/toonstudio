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

/** 더보기(넓은 화면: 단추 곁 목록)에서 항목 하나를 고른다. */
function chooseMore(name: string | RegExp, role: "menuitem" | "menuitemcheckbox" = "menuitem") {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  fireEvent.click(screen.getByRole(role, { name }));
}

async function openFinder() {
  const input = screen.getByRole<HTMLInputElement>("searchbox", { name: "설정 검색" });
  input.focus();
  await waitFor(() => expect(document.activeElement).toBe(input));
  return input;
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
  it("첫 화면은 그림 타일 다섯 칸이고 고른 칸만 아래에 연다", () => {
    renderSettings("/settings?project=keep");
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(["화면", "소리", "언어", "데이터", "계정"]);
    expect(tabs.map((tab) => tab.querySelector("img")?.getAttribute("src"))).toEqual(
      ["theme", "sound", "language", "drawer", "mirror"].map((name) => `/brand/ink-tide/objects/${name}.webp`),
    );
    expect(screen.getByRole("tab", { name: "화면" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    // 아직 열지 않은 칸의 내용은 그리지 않는다.
    expect(screen.queryByTestId("backup-import")).toBeNull();
    expect(screen.queryByRole("link", { name: "설정 목록으로" })).toBeNull();
  });

  it("화면 칸의 테마는 원고 세 장, 움직임은 그림 두 장이고 고르는 즉시 바뀐다", () => {
    renderSettings();
    const sheets = within(screen.getByRole("radiogroup", { name: "테마" })).getAllByRole("radio");
    expect(sheets.map((sheet) => sheet.textContent?.trim())).toEqual(["잉크", "페이퍼", "고대비"]);
    fireEvent.click(sheets[1]!);
    expect(sheets[1]!.getAttribute("aria-checked")).toBe("true");
    expect(sheets[0]!.getAttribute("aria-checked")).toBe("false");
    expect(document.documentElement.dataset.theme ?? localStorage.getItem("toonstudio-theme")).toContain("light");
    const motion = within(screen.getByRole("radiogroup", { name: "움직임" })).getAllByRole("radio");
    expect(motion.map((choice) => choice.textContent?.trim())).toEqual(["화려하게", "차분하게"]);
    // 나머지 테마 전체는 접힌 "테마 더보기"에 있다.
    const more = screen.getByRole("button", { name: "테마 더보기" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("appearance")).toBeNull();
    fireEvent.click(more);
    expect(screen.getByTestId("appearance")).toBeTruthy();
  });

  it("다른 칸을 들렀다 와도 방문한 계정 폼의 미저장 입력 DOM을 지킨다", () => {
    renderSettings("/settings?project=keep&view=account");
    fireEvent.click(screen.getByRole("button", { name: /연동 계정·계정 병합/ }));
    const draft = screen.getByLabelText("계정 통합 초안");
    fireEvent.change(draft, { target: { value: "draft-code-placeholder" } });
    fireEvent.click(screen.getByRole("tab", { name: "화면" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=display");
    expect(screen.getByLabelText("계정 통합 초안")).toBe(draft);
    expect(draft.closest("[hidden]")).not.toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "계정" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=account");
    expect(screen.getByLabelText("계정 통합 초안")).toBe(draft);
    expect(draft.closest("[hidden]")).toBeNull();
    expect(draft).toHaveProperty("value", "draft-code-placeholder");
  });

  it("탭을 고르면 주소(?view=)에 남고, 기존 섹션 앵커는 해당 칸을 연다", async () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: "데이터" }));
    expect(screen.getByTestId("location").textContent).toBe("/settings?view=data");
    expect(screen.getByTestId("backup-import")).toBeTruthy();
    cleanup();

    renderSettings("/settings#account-security");
    await waitFor(() => expect(screen.getByRole("tab", { name: "계정" }).getAttribute("aria-selected")).toBe("true"));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByTestId("delete-account")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: /내 정보/u }).getAttribute("href")).toBe("/me");
    // 연동 계정·계정 병합은 접힌 묶음에 두고, 열기 전에는 그리지 않는다.
    const disclosure = within(panel).getByRole("button", { name: /연동 계정·계정 병합/u });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    expect(within(panel).queryByTestId("connected-accounts")).toBeNull();
    fireEvent.click(disclosure);
    expect(within(panel).getByTestId("connected-accounts")).toBeTruthy();
    expect(within(panel).getByTestId("account-merge")).toBeTruthy();
  });

  it("소리 칸은 효과음과 음성 안내를 접지 않고 바로 보여 준다", async () => {
    renderSettings("/settings#settings-voice");
    await waitFor(() => expect(screen.getByRole("tab", { name: "소리" }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByRole("region", { name: "음성 안내 설정" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /소리 · 읽어주기 설정/u })).toBeNull();
  });

  it("연령 확인은 계정 칸에 있고 법적 차단 사유를 그대로 적는다", async () => {
    renderSettings("/settings#settings-age");
    await waitFor(() => expect(screen.getByRole("tab", { name: "계정" }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByText(/청소년보호법 제16조/u)).toBeTruthy();
    expect(screen.getByRole("button", { name: "19세 이상 차단 안내" })).toBeTruthy();
  });

  it("관련 설정 화면과 프로필은 더보기에서 한 번에 닿는다", () => {
    renderSettings();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const hrefs = screen.getAllByRole("menuitem").map((item) => item.getAttribute("href")).filter(Boolean);
    expect(screen.getByRole("menuitem", { name: "작업실 열기" }).getAttribute("href")).toBe("/studio");
    expect(hrefs).toEqual(expect.arrayContaining(["/me?tab=profile", "/membership", "/membership/usage", "/settings/ai", "/settings/api-keys", "/settings/integrations", "/settings/notifications", "/settings/role"]));
  });
});

describe("설정 검색", () => {
  it("처음부터 제목 곁에 검색칸이 보이고 다른 작업 중에는 초점을 빼앗지 않는다", async () => {
    renderSettings();
    const input = screen.getByRole("searchbox", { name: "설정 검색" });
    expect(input.closest(".settings-scene")).toBeTruthy();
    expect(document.activeElement).not.toBe(input);
    expect(await openFinder()).toBe(input);
    fireEvent.change(input, { target: { value: "알림" } });
    screen.getByRole("button", { name: "더보기" }).focus();
    expect(await openFinder()).toBe(input);
  });

  it("한글 조합 중에는 이동하지 않고 조합을 마친 뒤 효과음 설정에 초점을 맞춘다", async () => {
    renderSettings("/settings?project=keep&view=region");
    const input = await openFinder();
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "효과음" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=region");
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(document.activeElement?.id).toBe("settings-sound"));
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=sound");
    expect(input.value).toBe("");
  });

  it("검색 결과는 방향키와 Home, End로 탐색하고 Escape로 입력칸에 돌아온다", async () => {
    renderSettings();
    const input = await openFinder();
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

  it("띄어쓰기와 전각 문자를 정규화하고 프로필 편집과 웹 구독 안내로 연결한다", async () => {
    renderSettings();
    const input = await openFinder();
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
    const input = await openFinder();
    fireEvent.change(input, { target: { value: "계정 삭제" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(document.activeElement?.id).toBe("settings-account-delete"));
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "계정 탈퇴 안내" }));
    expect(screen.queryByTestId("account-merge")).toBeNull();
    expect(useApp.getState().recentSearches).toEqual(["그림"]);
  });

  it("방향키는 설정 칸만 바꾸고 작업 문맥을 보존한다", () => {
    renderSettings("/settings?project=keep&view=display");
    const first = screen.getByRole("tab", { name: "화면" });
    fireEvent.keyDown(first, { key: "ArrowUp" });
    const account = screen.getByRole("tab", { name: "계정" });
    expect(document.activeElement).toBe(account);
    expect(account.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(account, { key: "ArrowRight" });
    expect(document.activeElement).toBe(first);
    expect(screen.getByTestId("location").textContent).toBe("/settings?project=keep&view=display");
  });

  it("검색어로 다른 설정 화면을 찾고, 섹션 결과를 누르면 해당 칸이 열리고 검색어가 비워진다", async () => {
    renderSettings();
    const input = await openFinder();
    fireEvent.change(input, { target: { value: "알림" } });
    expect(within(screen.getByRole("list", { name: "설정 검색 결과" })).getByRole("link", { name: /알림 설정/ }).getAttribute("href")).toBe("/settings/notifications");
    fireEvent.change(input, { target: { value: "백업" } });
    fireEvent.click(screen.getByRole("button", { name: /내 데이터, 백업, 초기화/ }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/settings?view=data"));
    expect(input.value).toBe("");
  });

  it("머리말은 제목(설정) 하나로 시작하고 설명 문장이 없다", () => {
    renderSettings();
    const title = screen.getByRole("heading", { level: 1, name: "설정" });
    expect(title.previousElementSibling).toBeNull();
    expect(title.parentElement?.querySelector(".eyebrow, p")).toBeNull();
  });

  it("없는 단어를 검색하면 빈 결과 안내를 보여 준다", async () => {
    renderSettings();
    fireEvent.change(await openFinder(), { target: { value: "없는설정단어" } });
    expect(screen.getByText(/찾는 설정이 없어요/)).toBeTruthy();
  });
  it("데이터 초기화 범위를 지금(실제 개수)·초기화 뒤(0) 두 컷으로 보이고 확인 단계는 그대로 둔다", () => {
    useApp.setState({ ratings: { a: 4, b: 3 }, subscriptions: { a: true, b: false }, recentlyViewed: ["a"], recentSearches: ["검색어"] });
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: "데이터" }));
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


  it("전체 보기로 다섯 칸을 한 화면에 펼치고, 칸을 고르면 하나만 보는 상태로 돌아온다", () => {
    renderSettings();
    expect(screen.queryByRole("heading", { name: "데이터" })).toBeNull();
    chooseMore("전체 보기", "menuitemcheckbox");
    expect(screen.getByRole("heading", { name: "데이터" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "소리" })).toBeTruthy();
    expect(screen.getByTestId("delete-account")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "탭으로 보기" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("menuitemcheckbox", { name: "탭으로 보기" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("tab", { name: "계정" }));
    expect(screen.getByTestId("delete-account").closest("[hidden]")).toBeNull();
    expect(screen.queryByRole("heading", { name: "데이터" })).toBeNull();
  });

  it("첫 화면은 검색과 핵심 작업환경 카드·바로가기 3개를 유지하고, 보조 설정과 OpenRouter 보호 원칙은 접힌 단일 깊이 <details>에 둔다", () => {
    const { container } = renderSettings("/settings");

    expect(screen.getByRole("searchbox", { name: "설정 검색" })).toBeTruthy();
    expect(screen.getByTestId("settings-core-workspace-card")).toBeTruthy();

    const quickNav = screen.getByTestId("settings-creator-quick-links");
    const quickLinks = within(quickNav).getAllByRole("link");
    expect(quickLinks).toHaveLength(3);
    expect(quickLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/settings/notifications",
      "/settings/ai",
      "/settings/role",
    ]);

    const ratingDisclosure = screen.getByTestId("settings-rating-scale-disclosure") as HTMLDetailsElement;
    expect(ratingDisclosure.open).toBe(false);
    const aiPrivacyDisclosure = screen.getByTestId("settings-ai-privacy-disclosure") as HTMLDetailsElement;
    expect(aiPrivacyDisclosure.open).toBe(false);
    expect(aiPrivacyDisclosure.textContent).toContain("OpenRouter");
    expect(aiPrivacyDisclosure.textContent).toContain("ZDR");
    expect(aiPrivacyDisclosure.textContent).toContain("allow_fallbacks: false");

    const relatedDisclosure = screen.getByTestId("settings-related-links-disclosure") as HTMLDetailsElement;
    expect(relatedDisclosure.open).toBe(false);
    expect(container.querySelector("details details")).toBeNull();
  });

  it("화면 탭에 눈보호 캔버스 여백 톤 전환을 연결하고 문서 루트 속성에 즉시 반영한다", () => {
    renderSettings("/settings?view=display");
    const toggle = screen.getByTestId("studio-paper-comfort-toggle");
    const warmRadio = within(toggle).getByRole("radio", { name: "따뜻한 미색" });
    const nightRadio = within(toggle).getByRole("radio", { name: "야간 저반사" });
    const defaultRadio = within(toggle).getByRole("radio", { name: "기본" });

    fireEvent.click(warmRadio);
    expect(document.documentElement.getAttribute("data-studio-paper-comfort")).toBe("warm-paper");
    fireEvent.click(nightRadio);
    expect(document.documentElement.getAttribute("data-studio-paper-comfort")).toBe("night-low-glare");
    fireEvent.click(defaultRadio);
    expect(document.documentElement.getAttribute("data-studio-paper-comfort")).toBe("default");
  });
});
