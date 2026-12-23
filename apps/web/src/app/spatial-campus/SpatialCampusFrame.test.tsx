// @vitest-environment jsdom
import { useEffect, useState } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpatialCampusFrame } from "./SpatialCampusFrame";
import { campusBinding } from "@/shared/lib/spatial-campus/campus-bindings";
import { CAMPUS_RETURN_KEY } from "@/shared/lib/spatial-campus/campus-return";
import { useCreatorExperienceMode } from "@/shared/lib/creator-experience-mode";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";

const actor = vi.hoisted(() => ({ id: "user-A", ready: true }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: () => ({ data: { user: { id: actor.id } }, ready: actor.ready }) }));
vi.mock("./CampusRoom", () => ({ CampusRoom: ({ objects = [] }: { objects?: readonly { title: string }[] }) => <div data-testid="scene">Local world · {objects.map((item) => item.title).join(" · ")}</div> }));
vi.mock("@/shared/components/workspace/WorkspaceChrome", () => ({ WorkspaceBrand: () => <span>Brand</span>, WorkspaceBetaChip: () => null, WorkspaceSidebar: () => <aside>Navigation</aside>, WorkspaceAccountAction: () => null }));
vi.mock("@/shared/components/open-search-button", () => ({ OpenSearchButton: () => <button type="button">Search</button> }));
let mounts = 0;
/** 예전 둘째 줄(보기·공개 화면·원고로)은 머리의 ⋯ 안에 있다. 키보드로 열고 항목을 고른다. */
/** 보기 방식·공개 화면처럼 켜짐 상태가 있는 항목은 menuitemcheckbox, 나머지 동작은 menuitem이다. */
type MoreRole = "menuitem" | "menuitemcheckbox";
async function moreTrigger() {
  // The loading placeholder is replaced by the actual desktop menu trigger.
  return waitFor(() => {
    const trigger = screen.getByRole("button", { name: "작업 화면 도구" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    return trigger;
  });
}
async function chooseMore(name: string, role: MoreRole = "menuitem") {
  fireEvent.keyDown(await moreTrigger(), { key: "Enter" });
  fireEvent.click(await screen.findByRole(role, { name }));
}
async function moreItemNames(): Promise<string[]> {
  fireEvent.keyDown(await moreTrigger(), { key: "Enter" });
  await screen.findAllByRole("menuitem");
  const names = Array.from(document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]'), (item) => item.textContent ?? "");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  return names;
}
async function moreItemChecked(name: string): Promise<string | null> {
  fireEvent.keyDown(await moreTrigger(), { key: "Enter" });
  const checked = (await screen.findByRole("menuitemcheckbox", { name })).getAttribute("aria-checked");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  return checked;
}
function Draft() {
  const [value, setValue] = useState("");
  useEffect(() => { mounts += 1; }, []);
  return <textarea aria-label="private draft" value={value} onChange={(event) => setValue(event.target.value)} />;
}
function Fixture() {
  const location = useLocation(), navigate = useNavigate();
  const id = location.pathname.startsWith("/studio/")
    ? "creator-studio-project-document"
    : location.pathname.startsWith("/create/")
      ? "creator-work"
      : location.pathname.startsWith("/showcase/work/")
        ? "creator-showcase-work"
        : "experience-fortune";
  const binding = campusBinding(id, location.pathname, location.search);
  const route = binding?.surface === "room" ? { titleKo: "관측소", titleEn: "Observatory", hintKo: "", hintEn: "" } : null;
  return <><button type="button" onClick={() => navigate("/fortune?content=dream&cast=dark")}>visit fortune</button>
    <output data-testid="location">{location.pathname}{location.search}</output>
    <SpatialCampusFrame binding={binding} route={route}><Draft /></SpatialCampusFrame></>;
}
beforeEach(() => {
  mounts = 0; actor.id = "user-A"; actor.ready = true; sessionStorage.clear();
  useCreatorExperienceMode.setState({ mode: "virtual-studio" });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute("open"); } });
});
afterEach(() => { cleanup(); sessionStorage.clear(); });
describe("campus state continuity", () => {
  it("changes presentation without remounting inputs or rewriting domain query parameters", async () => {
    render(<MemoryRouter initialEntries={["/fortune?content=dream&cast=dark"]}><Fixture /></MemoryRouter>);
    const input = screen.getByRole("textbox", { name: "private draft" });
    fireEvent.change(input, { target: { value: "개인적인 꿈 기록" } });
    for (const mode of ["업무 보기", "집중 보기", "공간 보기"]) {
      await chooseMore(mode, "menuitemcheckbox");
      expect(await moreItemChecked(mode)).toBe("true");
      expect(screen.getByRole("textbox", { name: "private draft" })).toBe(input);
      expect((input as HTMLTextAreaElement).value).toBe("개인적인 꿈 기록");
      expect(screen.getByTestId("location").textContent).toBe("/fortune?content=dream&cast=dark");
    }
    await screen.findByTestId("scene");
    expect(mounts).toBe(1);
    expect(sessionStorage.getItem(CAMPUS_RETURN_KEY)).toBeNull();
  });
  it("retains an exact document reference and hides it immediately on account change", async () => {
    const view = render(<MemoryRouter initialEntries={["/studio/p/project-A/d/document-B?pageId=C"]}><Fixture /></MemoryRouter>);
    await waitFor(() => expect(sessionStorage.getItem(CAMPUS_RETURN_KEY)).toContain("document-B"));
    fireEvent.click(screen.getByRole("button", { name: "visit fortune" }));
    fireEvent.keyDown(await moreTrigger(), { key: "Enter" });
    expect((await screen.findByRole("menuitem", { name: "원고로" })).getAttribute("href")).toBe("/studio/p/project-A/d/document-B?pageId=C");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await act(async () => {
      actor.id = "user-B";
      view.rerender(<MemoryRouter initialEntries={["/studio/p/project-A/d/document-B?pageId=C"]}><Fixture /></MemoryRouter>);
    });
    expect(await moreItemNames()).not.toContain("원고로");
    expect(sessionStorage.getItem(CAMPUS_RETURN_KEY)).toBeNull();
  });
  it("has no map, scene, return context or storage writes on a protected invitation", () => {
    render(<MemoryRouter initialEntries={["/fortune?shareToken=private-token"]}><Fixture /></MemoryRouter>);
    expect(document.querySelector("[data-campus-controls] > button[aria-haspopup=dialog]")).toBeNull();
    expect(screen.queryByTestId("scene")).toBeNull();
    expect(sessionStorage.getItem(CAMPUS_RETURN_KEY)).toBeNull();
  });
  it("forces public reader previews into focus mode without campus map or scene", () => {
    render(
      <MemoryRouter initialEntries={["/create/work-1?view=reader&publicPreview=1"]}>
        <Fixture />
      </MemoryRouter>,
    );

    expect(document.querySelector("[data-campus-controls] > button[aria-haspopup=dialog]")).toBeNull();
    expect(screen.queryByTestId("scene")).toBeNull();
    expect(document.documentElement.dataset.campusMode).toBe("focus");
    expect(screen.getByRole("textbox", { name: "private draft" })).toBeTruthy();
  });

  it("forces canonical showcase reader previews into focus mode without campus map or scene", () => {
    render(
      <MemoryRouter initialEntries={["/showcase/work/work-1?view=reader&publicPreview=1"]}>
        <Fixture />
      </MemoryRouter>,
    );

    expect(document.querySelector("[data-campus-controls] > button[aria-haspopup=dialog]")).toBeNull();
    expect(screen.queryByTestId("scene")).toBeNull();
    expect(document.documentElement.dataset.campusMode).toBe("focus");
    expect(screen.getByRole("textbox", { name: "private draft" })).toBeTruthy();
  });

  it("머리에는 공간 지도·보기 줄이 없고, 공간 지도·보기 방식은 키보드로 여는 ⋯ 안에 있다", async () => {
    render(<MemoryRouter initialEntries={["/fortune"]}><Fixture /></MemoryRouter>);
    expect(document.querySelector("[data-campus-controls]")).toBeNull();
    const names = await moreItemNames();
    for (const name of ["공간 지도", "공간 보기", "업무 보기", "집중 보기", "공개 화면"]) expect(names, name).toContain(name);
    await screen.findByTestId("scene");
  });

  it("⋯의 '공간 지도'는 아홉 공간으로 바로 가는 판을 열고, Esc로 닫으면 ⋯로 초점이 돌아온다", async () => {
    render(<MemoryRouter initialEntries={["/fortune"]}><Fixture /></MemoryRouter>);
    const trigger = await moreTrigger();
    await chooseMore("공간 지도");
    const dialog = await screen.findByRole("dialog", { name: "공간 지도" });
    expect(dialog.querySelectorAll(".campus-place")).toHaveLength(9);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "공간 지도" })).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
  it("hides a private domain without remounting or persisting its draft", async () => {
    const view = render(<MemoryRouter initialEntries={["/fortune?content=dream"]}><Fixture /></MemoryRouter>);
    const input = screen.getByRole("textbox", { name: "private draft" });
    fireEvent.change(input, { target: { value: "공유하면 안 되는 꿈 기록" } });
    await chooseMore("공개 화면", "menuitemcheckbox");

    expect(view.container.querySelector('[data-campus-privacy="hidden"]')).toBeTruthy();
    expect(screen.getByRole("region", { name: "개인 작업 보호" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "private draft" })).toBeNull();
    expect(input.isConnected).toBe(true);
    expect((input as HTMLTextAreaElement).value).toBe("공유하면 안 되는 꿈 기록");
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("공유하면 안 되는 꿈 기록");
    expect(screen.getByTestId("location").textContent).toBe("/fortune?content=dream");

    await chooseMore("가림 해제", "menuitemcheckbox");
    expect(screen.getByRole("textbox", { name: "private draft" })).toBe(input);
    expect((input as HTMLTextAreaElement).value).toBe("공유하면 안 되는 꿈 기록");
    expect(mounts).toBe(1);
  });
  it("resets presentation privacy and remounts private state when the account identity changes", async () => {
    const view = render(<MemoryRouter initialEntries={["/fortune"]}><Fixture /></MemoryRouter>);
    const previousInput = screen.getByRole("textbox", { name: "private draft" });
    fireEvent.change(previousInput, { target: { value: "user-A only" } });
    await chooseMore("공개 화면", "menuitemcheckbox");
    expect(screen.getByRole("region", { name: "개인 작업 보호" })).toBeTruthy();

    actor.id = "user-B";
    view.rerender(<MemoryRouter initialEntries={["/fortune"]}><Fixture /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByRole("region", { name: "개인 작업 보호" })).toBeNull());
    const nextInput = screen.getByRole("textbox", { name: "private draft" });
    expect(nextInput).not.toBe(previousInput);
    expect((nextInput as HTMLTextAreaElement).value).toBe("");
    const names = await moreItemNames();
    expect(names).toContain("공개 화면");
    expect(names).not.toContain("가림 해제");
    expect(mounts).toBe(2);
  });
});
describe("campus domain projection aggregation", () => {
  it("combines multiple public sources inside the current district and rejects private cross-district data", async () => {
    const binding = campusBinding("catalog-search", "/search");
    const route = { titleKo: "이야기 도서관", titleEn: "Story library", hintKo: "", hintEn: "" };
    render(<MemoryRouter initialEntries={["/search"]}>
      <SpatialCampusFrame binding={binding} route={route}>
        <CampusObjectSource objects={[{ id: "story-A", title: "Story A", href: "/title/story-A", kind: "story", exposure: "public" }]} />
        <CampusObjectSource objects={[
          { id: "story-B", title: "Story B", href: "/title/story-B", kind: "story", exposure: "public" },
          { id: "project-A", title: "Private Project", href: "/production/projects/project-A/overview", kind: "project", exposure: "private" },
        ]} />
      </SpatialCampusFrame>
    </MemoryRouter>);
    const scene = await screen.findByTestId("scene");
    await waitFor(() => expect(scene.textContent).toContain("Story A"));
    expect(scene.textContent).toContain("Story B");
    expect(scene.textContent).not.toContain("Private Project");
  });
  it("removes private project objects from the scene while presentation privacy is active", async () => {
    const binding = campusBinding("production-project-overview", "/production/projects/project-A/overview");
    const route = { titleKo: "제작관", titleEn: "Production", hintKo: "", hintEn: "" };
    render(<MemoryRouter initialEntries={["/production/projects/project-A/overview"]}>
      <SpatialCampusFrame binding={binding} route={route}>
        <CampusObjectSource objects={[
          { id: "project-A", title: "Private Project", href: "/production/projects/project-A/overview", kind: "project", exposure: "private" },
        ]} />
      </SpatialCampusFrame>
    </MemoryRouter>);

    const scene = await screen.findByTestId("scene");
    await waitFor(() => expect(scene.textContent).toContain("Private Project"));
    await chooseMore("공개 화면", "menuitemcheckbox");
    await waitFor(() => expect(scene.textContent).not.toContain("Private Project"));
    await chooseMore("가림 해제", "menuitemcheckbox");
    await waitFor(() => expect(scene.textContent).toContain("Private Project"));
  });
});
