// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { campusDistrict, type CampusDistrict } from "@/shared/lib/spatial-campus/campus-model";
import { CampusContext, type CampusContextValue } from "./campus-context";
import { CampusControls } from "./CampusControls";

function context(district = campusDistrict("service")): CampusContextValue {
  return {
    binding: { routeId: "settings", districtId: "service", surface: "native", private: false },
    district, mode: "task", privacyMode: false, privacySensitive: false, returnHref: "/studio",
    setMode: vi.fn(), setPrivacyMode: vi.fn(),
  };
}
function controls(value: CampusContextValue, compact = false, path = "/") {
  return <MemoryRouter initialEntries={[path]}><CampusContext.Provider value={value}><CampusControls compact={compact} /></CampusContext.Provider></MemoryRouter>;
}
beforeEach(() => {
  useI18n.getState().setLang("ko");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute("open"); } });
});
afterEach(() => cleanup());

describe("공간 지도 이름과 현재 공간", () => {
  it("보기 설정을 접어 작업을 먼저 보여 주되 공개 화면 보호는 항상 노출한다", async () => {
    const value = { ...context(), binding: { ...context().binding, surface: "room" as const }, privacySensitive: true };
    render(controls(value));
    // 보기 설정은 "보기: 업무"처럼 이름과 지금 값을 한 번에 읽는다(가운뎃점으로 상태를 덧붙이지 않는다).
    const summary = (await screen.findByText("보기: 업무")).closest("summary") as HTMLElement;
    expect(summary).not.toBeNull();
    expect(summary.textContent).not.toContain("·");
    const menu = summary.closest("details");
    expect(menu?.open).toBe(false);
    const privacy = screen.getByRole("button", { name: "공개 화면 모드 켜기" });
    expect(privacy.closest("details")).toBeNull();
    fireEvent.click(privacy);
    expect(value.setPrivacyMode).toHaveBeenCalledWith(true);
    fireEvent.click(summary);
    expect(menu?.open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "공간" }));
    expect(value.setMode).toHaveBeenCalledWith("scene");
    expect(screen.getByRole("link", { name: "작업으로 돌아가기" }).getAttribute("href")).toBe("/studio");
  });
  it.each([
    ["ko", false, "공간 지도", "안내·설정관 · 공간 지도 열기"],
    ["en", false, "Space map", "Help & settings · Open space map"],
    ["ko", true, "공간 지도", "공간 지도 열기"],
    ["en", true, "Space map", "Open space map"],
  ] as const)("%s의 compact=%s 지도 이름이 보이는 명칭과 열기 목적을 유지한다", async (locale, compact, caption, accessibleName) => {
    useI18n.getState().setLang(locale);
    render(controls(context(), compact));
    const trigger = await screen.findByRole("button", { name: accessibleName });
    expect(trigger.textContent).toBe(caption);
    expect(trigger.getAttribute("aria-label")?.toLocaleLowerCase()).toContain(caption.toLocaleLowerCase());
    trigger.focus(); fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: locale === "ko" ? "창작 세계의 공간 지도" : "Creative space map" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it.each(["ko", "en"])("%s의 외부 공간 이름이 바뀌어도 같은 조작부의 음성 이름에 즉시 반영한다", async (locale) => {
    useI18n.getState().setLang(locale);
    const district: CampusDistrict = { ...campusDistrict("service"), label: { ko: "내 스튜디오 7호", en: "My studio 7" } };
    const value = context(district), purpose = locale === "ko" ? "공간 지도 열기" : "Open space map";
    const caption = locale === "ko" ? district.label.ko : district.label.en;
    const view = render(controls(value));
    const trigger = await screen.findByRole("button", { name: `${caption} · ${purpose}` });
    const next = { ...value, district: { ...district, label: { ko: "내 스튜디오 8호", en: "My studio 8" } } };
    view.rerender(controls(next));
    const nextCaption = locale === "ko" ? next.district.label.ko : next.district.label.en;
    expect(screen.getByRole("button", { name: `${nextCaption} · ${purpose}` })).toBe(trigger);
    expect(trigger.textContent).toBe(locale === "ko" ? "공간 지도" : "Space map");
    expect(trigger.getAttribute("title")).toBe(nextCaption);
  });

  it.each([
    ["ko", "/library", "library", "내 서재", "공간 지도"],
    ["en", "/library", "library", "My library", "Space map"],
    ["ko", "/settings", "service", "환경 설정", "공간 지도"],
    ["en", "/discover", "library", "Discover works", "Space map"],
  ] as const)("%s %s 지도 단추의 음성 이름은 위치 줄에 보이는 화면 이름으로 시작하고 보이는 글자를 담는다", async (locale, path, districtId, location, caption) => {
    useI18n.getState().setLang(locale);
    render(controls(context(campusDistrict(districtId)), false, path));
    const purpose = locale === "ko" ? "공간 지도 열기" : "Open space map";
    const trigger = await screen.findByRole("button", { name: `${location} · ${purpose}` });
    expect(trigger.textContent).toBe(caption);
    expect(trigger.getAttribute("aria-label")?.toLocaleLowerCase()).toContain(caption.toLocaleLowerCase());
    expect(trigger.getAttribute("title")).toBe(location);
    // 화면에 보이지 않는 공간 이름(이야기 도서관·안내·설정관)을 이름 앞에 두지 않는다.
    expect(trigger.getAttribute("aria-label")).not.toContain(campusDistrict(districtId).label[locale]);
  });

  it("떠서 열리는 보기 설정은 Esc(초점은 여는 단추로)와 바깥 누르기로 닫히고, 안을 누르면 열린 채 둔다", async () => {
    const value = { ...context(), binding: { ...context().binding, surface: "room" as const } };
    render(controls(value));
    const summary = (await screen.findByText("보기: 업무")).closest("summary") as HTMLElement;
    const menu = summary.closest("details") as HTMLDetailsElement;
    fireEvent.click(summary);
    expect(menu.open).toBe(true);
    const select = screen.getByLabelText("장소 바로 이동");
    select.focus();
    fireEvent.keyDown(select, { key: "Escape" });
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    fireEvent.click(summary);
    fireEvent.pointerDown(screen.getByRole("button", { name: "집중" }));
    expect(menu.open).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(menu.open).toBe(false);
  });

  it("native가 아닌 작업의 compact 지도 비노출 계약을 이름 변경으로 넓히지 않는다", () => {
    const value = context();
    render(controls({ ...value, binding: { ...value.binding, surface: "protected" } }, true));
    expect(screen.queryByRole("button")).toBeNull();
  });
});
