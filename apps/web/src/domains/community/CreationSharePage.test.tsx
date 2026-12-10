// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CreationSharePage } from "./CreationSharePage";
import { fanCafeDraftStorageKey } from "./components/fan-cafe-composer-draft";
import { readCreationShareDraft, stageCreationShareDraft } from "./creation-share-draft";

import { useI18n } from "@/shared/lib/i18n";

const mocks = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), actor: "member-a", storeActor: "member-a", revision: 0,
  listeners: new Set<() => void>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.actor,
  getAuthSessionRevision: () => mocks.revision,
  listeners: mocks.listeners,
}));
vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({ requestAuthModalOpen: vi.fn() }));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: mocks.post },
  getApiErrorMessage: async () => "입력한 내용은 유지돼요.",
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (select: (state: { userId: string; sessionToken: null }) => unknown) => select({ userId: mocks.storeActor, sessionToken: null }),
}));
vi.mock("@/shared/hooks/use-celebrate", () => ({ useCelebrate: () => vi.fn() }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: () => undefined }));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));
vi.mock("./components/fan-cafe-post-card", () => ({ default: ({ post }: { post: { title: string } }) => <article>{post.title}</article> }));

const imageOne = "data:image/png;base64,aGVsbG8=";
const imageTwo = "data:image/png;base64,d29ybGQ=";
const original = {
  source: "image" as const, title: "원래 제목", text: "보존할 원문 ".repeat(250), images: [imageOne, imageTwo],
};
const editedTitle = "그룹에 보일 제목";
const editedText = "직접 고른 문장만 그룹에 공유합니다.";
const groups = [
  { slug: "group-a", name: "그룹 A", visibility: "private", viewerCanViewContent: true, viewerCanPost: true, status: "active" },
  { slug: "group-b", name: "그룹 B", visibility: "public", viewerCanViewContent: true, viewerCanPost: true, status: "active" },
];
const created = {
  id: "post-a", kind: "fanart", scope: "cafe", targetId: "group-a", targetLabel: "그룹 A",
  author: { id: "member-a", name: "작성자" }, title: editedTitle, text: editedText,
  images: [imageTwo], tags: [], replyCount: 0, createdAt: "2026-12-10T00:00:00.000Z",
};

function SwitchDraft({ url }: { readonly url: string }) {
  const navigate = useNavigate();
  return <button type="button" onClick={() => { void navigate(url); }}>다른 공유 초안</button>;
}
function page(url: string, nextUrl?: string) {
  return render(<MemoryRouter initialEntries={[url]}>
    {nextUrl && <SwitchDraft url={nextUrl} />}
    <CreationSharePage />
  </MemoryRouter>);
}
async function chooseGroup(slug: "group-a" | "group-b") {
  await screen.findByRole("option", { name: /그룹 A/u });
  fireEvent.change(screen.getByRole("combobox", { name: /게시할 그룹/u }), { target: { value: slug } });
}
function preparation() {
  return screen.getByRole("region", { name: "공유할 창작 초안" });
}
function preparedTitle() {
  return within(preparation()).getByRole<HTMLInputElement>("textbox", { name: "공유 제목" });
}
function preparedText() {
  return within(preparation()).getByRole<HTMLTextAreaElement>("textbox", { name: "공유할 본문" });
}
function editPreparation() {
  fireEvent.change(preparedTitle(), { target: { value: editedTitle } });
  fireEvent.change(preparedText(), { target: { value: editedText } });
  const [exclude] = within(preparation()).getAllByRole("button", { name: "이 글에서 제외" });
  if (!exclude) throw new Error("제외할 공유 이미지를 찾지 못했어요.");
  fireEvent.click(exclude);
}
function expectEditedPreparation() {
  expect(preparedTitle().value).toBe(editedTitle);
  expect(preparedText().value).toBe(editedText);
  const images = within(preparation()).getAllByRole("img");
  expect(images).toHaveLength(1);
  expect(images[0]?.getAttribute("src")).toBe(imageTwo);
}
function switchActor(actor: string) {
  mocks.actor = actor;
  mocks.revision += 1;
  mocks.listeners.forEach((listener) => listener());
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  mocks.storeActor = "member-a";
  switchActor("member-a");
  useI18n.setState({ lang: "ko" });
  mocks.get.mockImplementation(async (url: string) => url === "/community/cafes"
    ? { items: groups }
    : { items: [], hasMore: false, nextCursor: null });
  mocks.post.mockResolvedValue(created);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("게시가 끝나야 글 주소만 제공하고 복사가 막히면 직접 선택할 주소를 보여준다", async () => {
  const staged = stageCreationShareDraft(original, "member-a", () => true);
  const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(undefined);
  const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    page(staged.url);
    await chooseGroup("group-a");
    expect(screen.queryByRole("button", { name: "보드 글 링크 복사" })).toBeNull();
    editPreparation();
    fireEvent.click(screen.getByRole("button", { name: "작성 화면으로 가져오기" }));
    fireEvent.click(screen.getByRole("button", { name: "글 올리기" }));
    const button = await screen.findByRole("button", { name: "보드 글 링크 복사" });
    expect(writeText).not.toHaveBeenCalled();
    const address = window.location.origin + "/community/post/post-a";
    fireEvent.click(button);
    const input = await screen.findByRole<HTMLInputElement>("textbox", { name: /아래 주소를 직접 복사/u });
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe(address);
    expect(screen.queryByText("글 링크를 복사했어요.")).toBeNull();
    await chooseGroup("group-b");
    fireEvent.click(button);
    await screen.findByText("글 링크를 복사했어요.");
    expect(writeText.mock.calls).toEqual([[address], [address]]);
    act(() => switchActor("member-b"));
    expect(screen.queryByRole("button", { name: "보드 글 링크 복사" })).toBeNull();
  } finally {
    if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("그룹 A→B→A 전환에도 직접 편집한 제목·본문·이미지 제외를 보존하고 명시 게시만 전송한다", async () => {
  const staged = stageCreationShareDraft(original, "member-a", () => true);
  page(staged.url);
  await chooseGroup("group-a");
  expect(preparedText().value).toBe(original.text);
  const counterId = preparedText().getAttribute("aria-describedby");
  expect(counterId).toBeTruthy();
  expect(document.getElementById(counterId ?? "")?.textContent).toContain("1200");
  editPreparation();
  await chooseGroup("group-b");
  expectEditedPreparation();
  await chooseGroup("group-a");
  expectEditedPreparation();
  expect(mocks.post).not.toHaveBeenCalled();
  expect(readCreationShareDraft(staged.id, "member-a", () => true)).toMatchObject(original);
  fireEvent.click(screen.getByRole("button", { name: "작성 화면으로 가져오기" }));
  expect(mocks.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "글 올리기" }));
  await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
  expect(mocks.post).toHaveBeenCalledWith("/community/posts", expect.objectContaining({
    scope: "cafe", targetId: "group-a", title: editedTitle, text: editedText, images: [imageTwo],
  }), expect.anything());
  await screen.findByText("그룹 보드에 올렸어요.");
  expect(readCreationShareDraft(staged.id, "member-a", () => true)).toBeNull();
});

it("다른 그룹에 복원할 글이 있어도 준비 편집본과 그 그룹의 기기 원고를 함께 보존한다", async () => {
  const key = fanCafeDraftStorageKey("member-a", "cafe", "group-b");
  const saved = JSON.stringify({ title: "기존 그룹 원고", text: "그룹 B에서 쓰던 글", tags: "", composeKind: "talk", savedAt: "" });
  localStorage.setItem(key, saved);
  const staged = stageCreationShareDraft(original, "member-a", () => true);
  page(staged.url);
  await chooseGroup("group-a");
  editPreparation();
  await chooseGroup("group-b");
  expectEditedPreparation();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "작성 화면으로 가져오기" }).disabled).toBe(true);
  expect(localStorage.getItem(key)).toBe(saved);
  await chooseGroup("group-a");
  expectEditedPreparation();
  expect(localStorage.getItem(key)).toBe(saved);
  expect(mocks.post).not.toHaveBeenCalled();
});

it("native 계정 전환은 준비 편집본을 다른 계정에 노출하지 않고 원래 계정 복귀 시 원문을 다시 읽는다", async () => {
  const staged = stageCreationShareDraft(original, "member-a", () => true);
  page(staged.url);
  await chooseGroup("group-a");
  editPreparation();
  act(() => switchActor("member-b"));
  expect(screen.queryByRole("textbox", { name: "공유할 본문" })).toBeNull();
  expect(screen.getByText("공유할 초안을 불러오지 못했어요.")).toBeTruthy();
  expect(readCreationShareDraft(staged.id, "member-b", () => true)).toBeNull();
  act(() => switchActor("member-a"));
  await chooseGroup("group-a");
  expect(preparedTitle().value).toBe(original.title);
  expect(preparedText().value).toBe(original.text);
  expect(within(preparation()).getAllByRole("img")).toHaveLength(2);
  expect(mocks.post).not.toHaveBeenCalled();
});

it("같은 계정에서도 다른 draftId로 이동하면 이전 준비 편집본을 섞지 않는다", async () => {
  const first = stageCreationShareDraft(original, "member-a", () => true);
  const secondInput = { source: "conversation" as const, title: "다른 대화 제목", text: "새로 선택한 대화 내용", images: [] };
  const second = stageCreationShareDraft(secondInput, "member-a", () => true);
  page(first.url, second.url);
  await chooseGroup("group-a");
  editPreparation();
  fireEvent.click(screen.getByRole("button", { name: "다른 공유 초안" }));
  await chooseGroup("group-a");
  expect(preparedTitle().value).toBe(secondInput.title);
  expect(preparedText().value).toBe(secondInput.text);
  expect(within(preparation()).queryAllByRole("img")).toHaveLength(0);
  expect(readCreationShareDraft(first.id, "member-a", () => true)).toMatchObject(original);
  expect(mocks.post).not.toHaveBeenCalled();
});
