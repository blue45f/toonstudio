// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { STORYWORLD_DRAFT_NAMESPACE } from "./draft-store";
import { STORYWORLD_DEMO_PROJECT } from "./studio-storyworld-causality";
import { storyworldIssueDispositionKey } from "./studio-storyworld-issue-dispositions";
import { StudioStoryworldLabPage } from "./StudioStoryworldLabPage";

import { useI18n } from "@/shared/lib/i18n";

const db = vi.hoisted(() => ({ rows: new Map<string, string>(), kvGet: vi.fn(), kvSet: vi.fn() }));
vi.mock("../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: async () => db }));
const key = (id: string) => `toonspectrum:storyworld-lab:v1:work:${id}`;
const rowKey = (id: string) => `${STORYWORLD_DRAFT_NAMESPACE}:${key(id)}`;
const saved = (id: string) => JSON.parse(db.rows.get(rowKey(id)) ?? "null");
function page(workId: string) {
  return <MemoryRouter><StudioStoryworldLabPage key={workId} workId={workId} remixSourceWorkId={null} /></MemoryRouter>;
}

// 처음 열 때 비동기로 채워지는 화면(편집기 첫 그리기, 공유 세계관의 레지스트리 읽기, 개연성 허브의 지연 로딩과 점검)은
// findBy 기본 대기시간(1초)에 맡기지 않는다. 로컬에서 레지스트리는 수십 ms 지만 허브는 모듈을 미리 불러 둬도 0.35~0.5초가 들어,
// 로컬보다 2.4~3.4배 느렸던 부하 큰 CI 에서는 1초에 닿는다. 저장소의 지연 로딩 시험 관례(LAZY_LOAD_TIMEOUT_MS)대로 15초까지 기다린다.
const ASYNC_SURFACE_TIMEOUT_MS = 15_000;

async function ready() { await screen.findByRole("navigation", { name: "스토리월드 랩 섹션" }, { timeout: ASYNC_SURFACE_TIMEOUT_MS }); }
/**
 * 편집기가 뜨면 "처리 기록" 읽기가 비동기로 시작된다. 이 읽기와 "공유 세계관" 탭의 레지스트리 읽기는 같은 모듈(universe-store)에서
 * `import("../studio-local-database-runtime")` 를 각각 부르는데, vitest 의 vi.mock 은 한 모듈에서 동시에 진행 중인 동적 import 의
 * 두 번째부터 모의를 건너뛰고 실제 모듈을 불러온다. 두 읽기가 겹치면 레지스트리 읽기가 실제 모듈의 "DedicatedWorker is unavailable"
 * 로 거절되어 입력칸이 끝내 그려지지 않는다(대기 시간을 늘려도 소용없다). 처리 기록 읽기는 React 가 효과를 비울 때 시작되는데,
 * 그 시점은 타이머와 React 스케줄러의 선후로 정해져 가끔(무부하 로컬에서도 약 4%) ready() 가 돌아온 뒤로 밀린다. 그러면 시험이
 * 곧바로 탭을 여는 사이 두 읽기가 같은 틱에 시작된다. 그래서 다음 화면을 열기 전에 처리 기록 읽기가 저장소까지 닿은 것
 * (= import 가 끝난 것)을 확인한다. vitest 4.1 에서 확인했다.
 */
async function settleDispositionRead(workId: string) {
  await waitFor(
    () => expect(db.kvGet).toHaveBeenCalledWith(STORYWORLD_DRAFT_NAMESPACE, storyworldIssueDispositionKey(key(workId))),
    { timeout: ASYNC_SURFACE_TIMEOUT_MS },
  );
}
async function open(workId: string) {
  const view = render(page(workId));
  await ready();
  await settleDispositionRead(workId);
  return view;
}
/** 4개 핵심 섹션과 세부 보기/고급 드로어 사이를 이동한다. */
function openStoryworldSection(groupLabel: string, subTabLabel?: string) {
  const nav = screen.getByRole("navigation", { name: "스토리월드 랩 섹션" });
  fireEvent.click(within(nav).getByRole("button", { name: new RegExp(`^${groupLabel}`) }));
  if (subTabLabel) {
    const subtabs = screen.getByRole("tablist", { name: `${groupLabel} 세부 보기` });
    fireEvent.click(within(subtabs).getByRole("tab", { name: new RegExp(`^${subTabLabel}`) }));
  }
}
function openAdvancedSection(tabLabel: string) {
  const drawer = document.querySelector<HTMLDetailsElement>('[data-storyworld-advanced-drawer="true"]');
  if (drawer && !drawer.open) {
    fireEvent.click(screen.getByText("도구 더보기"));
  }
  const advancedGroup = screen.getByRole("group", { name: "고급 및 설정 파일" });
  fireEvent.click(within(advancedGroup).getByRole("button", { name: new RegExp(`^${tabLabel}`) }));
}
/** "공유 세계관" 탭은 레지스트리를 읽은 뒤에야 입력칸을 그린다. 읽기가 실패하면 입력칸 대신 오류 안내만 남으므로, 그 문구를 실패 사유로 드러낸다. */
async function findUniverseNameField() {
  try {
    return await screen.findByLabelText("새 공유 세계관 이름", undefined, { timeout: ASYNC_SURFACE_TIMEOUT_MS });
  } catch (error) {
    const reason = screen.queryAllByRole("alert").map((alert) => alert.textContent).join(" ");
    throw reason ? new Error(`공유 세계관 레지스트리를 읽지 못했습니다: ${reason}`, { cause: error }) : error;
  }
}
/** "설정 파일" 탭의 직접 편집기는 닫힌 채 시작하므로, 고급 드로어에서 탭을 열고 편집기까지 열어 글자판을 돌려준다. */
function openSettingsEditor() {
  openAdvancedSection("설정 파일");
  fireEvent.click(screen.getByRole("button", { name: "직접 편집 열기" }));
  return screen.getByRole("textbox", { name: "세계관 설정 직접 편집" });
}
function applySettingsText(value: string) {
  fireEvent.change(openSettingsEditor(), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "적용하고 다시 점검하기" }));
}
function editProject(title: string) {
  applySettingsText(JSON.stringify({ ...STORYWORLD_DEMO_PROJECT, id: "authored-test", title }));
}

// 개연성 점검 허브는 탭을 처음 열 때 내려받는 지연 로딩 모듈이다. 변환 캐시가 차가운 환경(CI)에서는
// 첫 변환이 findBy 기본 대기시간(1초)을 넘길 수 있어, 개별 테스트의 대기시간과 섞이지 않도록 미리 불러 둔다.
beforeAll(async () => {
  await import("./plausibility/StudioStoryPlausibilityHub");
}, 60_000);

describe("Storyworld actual page integration", () => {
  beforeEach(() => {
    db.rows.clear();
    db.kvGet.mockReset().mockImplementation(async (namespace: string, id: string) => db.rows.get(`${namespace}:${id}`) ?? null);
    db.kvSet.mockReset().mockImplementation(async (namespace: string, id: string, value: string) => { db.rows.set(`${namespace}:${id}`, value); });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  it("uses the real href contract and labels demo data", async () => {
    await open("work-first");
    expect(screen.getByRole("link", { name: "Studio 편집기로 돌아가기" }).getAttribute("href")).toBe("/studio/work/work-first/canvas");
    expect(screen.getByText(/예시 데이터 ·/)).toBeTruthy();
    expect(screen.getByLabelText("세계관 설정 파일 고르기")).toBeTruthy();
    expect(screen.getByText(/이 예시는 작품 준비도에 반영되지 않아요/)).toBeTruthy();
  });
  it("does not project the untouched demo seed into project readiness", async () => {
    const localWrite = vi.spyOn(Storage.prototype, "setItem");
    await open("work-demo-seed");
    await waitFor(() => expect(saved("work-demo-seed")?.project.title).toBe(STORYWORLD_DEMO_PROJECT.title));
    const diagnosticWrites = localWrite.mock.calls.filter(([storageKey]) => storageKey === "toonstudio:project-diagnostic-source:v1:work-demo-seed");
    expect(diagnosticWrites).toHaveLength(0);
    expect(screen.getByText(/예시 세계관은 저장했지만 실제 작품 준비도에는 반영하지 않았어요./)).toBeTruthy();
  });
  it("세부 탭을 화살표와 Home, End로 이동해도 선택과 초점이 같은 곳에 남는다", async () => {
    await open("work-keyboard");
    const tabs = within(screen.getByRole("tablist", { name: "플롯·타임라인 세부 보기" })).getAllByRole("tab");
    const keys = [["ArrowLeft", 2], ["Home", 0], ["ArrowRight", 1], ["End", 2], ["ArrowRight", 0]] as const;
    tabs[0]!.focus();
    for (const [key, target] of keys) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(document.activeElement).toBe(tabs[target]);
      expect(tabs.filter((tab) => tab.tabIndex === 0)).toEqual([tabs[target]]);
      expect(tabs[target]?.getAttribute("aria-selected")).toBe("true");
      const panel = document.getElementById(tabs[target]!.getAttribute("aria-controls")!);
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.getAttribute("aria-labelledby")).toBe(tabs[target]!.id);
    }
  });

  it("세계관 요약의 인물 그림에서 실제 편집 양식으로 이동한다", async () => {
    await open("work-summary");
    const summary = screen.getByTestId("storyworld-causality-visual-hud");
    fireEvent.click(within(summary).getByRole("button", { name: /등장인물/ }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("설정 관리");
    expect(screen.getByLabelText("이름")).toBeTruthy();
  });

  it("opens every user-facing analysis surface", async () => {
    await open("work-tabs");
    const nav = screen.getByRole("navigation", { name: "스토리월드 랩 섹션" });
    expect(within(nav).getAllByRole("button")).toHaveLength(4);
    const drawer = document.querySelector<HTMLDetailsElement>('[data-storyworld-advanced-drawer="true"]');
    expect(drawer?.open).toBe(false);

    openStoryworldSection("캐릭터·관계", "설정 관리");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("설정 관리");
    openStoryworldSection("캐릭터·관계", "인물 지식");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("인물 지식");
    openStoryworldSection("플롯·타임라인", "모순·위험");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("모순·위험");
    openStoryworldSection("플롯·타임라인", "다른 전개");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("다른 전개");
    openStoryworldSection("세계관·복선", "복선 약속");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("복선 약속");
    openAdvancedSection("창의 기능 지도");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("창의 기능 지도");
    openAdvancedSection("설정 파일");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("설정 파일");
    openStoryworldSection("플롯·타임라인", "대시보드");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("대시보드");

    // 뒤에 늘어난 두 화면은 처음 열 때 비동기로 내용을 채우므로, 채워진 것을 보고 다음으로 넘어간다.
    openStoryworldSection("세계관·복선", "공유 세계관");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("공유 세계관");
    await findUniverseNameField();
    openStoryworldSection("개연성 점검");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("개연성 점검");
    await screen.findByRole("heading", { name: "점검 범위" }, { timeout: ASYNC_SURFACE_TIMEOUT_MS });
  });
  it("keeps authored JSON in SQLite while projecting readiness diagnostics to project storage", async () => {
    const localWrite = vi.spyOn(Storage.prototype, "setItem");
    await open("work-save");
    localWrite.mockClear();
    editProject("내가 만든 세계");
    await waitFor(() => expect(saved("work-save")?.project.title).toBe("내가 만든 세계"));
    expect(db.kvSet).toHaveBeenCalledWith(STORYWORLD_DRAFT_NAMESPACE, key("work-save"), expect.any(String));
    await waitFor(() => expect(localWrite).toHaveBeenCalled());
    expect(localWrite.mock.calls.every(([storageKey]) => storageKey === "toonstudio:project-diagnostic-source:v1:work-save")).toBe(true);
  });
  it("keeps A-to-B-to-A private drafts isolated on real keyed remounts", async () => {
    const view = await open("work-a");
    editProject("A의 사적인 초안");
    await waitFor(() => expect(saved("work-a")?.project.title).toBe("A의 사적인 초안"));
    view.rerender(page("work-b"));
    await ready();
    await waitFor(() => expect(saved("work-b")?.project.title).toBe(STORYWORLD_DEMO_PROJECT.title));
    expect(saved("work-a").project.title).toBe("A의 사적인 초안");
    view.rerender(page("work-a"));
    await ready();
    expect(within(screen.getByRole("complementary")).getByText("A의 사적인 초안")).toBeTruthy();
    const router = readFileSync(resolve(process.cwd(), "apps/web/src/domains/creator/studio-router/StudioRouter.tsx"), "utf8");
    expect(router).toContain("key={resolution.lifecycleKey}");
  });
  it("keeps the current project after malformed JSON is rejected", async () => {
    await open("work-invalid");
    applySettingsText("{broken");
    // 내부 파서 문구가 아니라 작가가 다음에 할 일을 알려 주는 안내가 나온다.
    expect(screen.getByRole("alert").textContent).toContain("설정 파일을 읽을 수 없어요");
    await waitFor(() => expect(saved("work-invalid")?.project.title).toBe(STORYWORLD_DEMO_PROJECT.title));
  });
  it("파일 선택이 실패해도 원고는 바꾸지 않고 같은 자리에서 다시 고를 수 있다", async () => {
    await open("work-invalid-file");
    const input = screen.getByLabelText("세계관 설정 파일 고르기");
    fireEvent.change(input, { target: { files: [new File(["{broken"], "story.json", { type: "application/json" })] } });
    const retry = await screen.findByRole("button", { name: "다시 고르기" });
    expect(screen.getByRole("alert").textContent).toContain("불러오지 못했어요");
    expect(saved("work-invalid-file")?.project.title).toBe(STORYWORLD_DEMO_PROJECT.title);
    fireEvent.click(retry);
    expect(screen.getByRole("heading", { name: "설정 불러오기" })).toBe(document.activeElement);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.getByRole("button", { name: "세계관 파일" })).toBe(document.activeElement);
  });

  it("rejects excessive scene counts before analysis", async () => {
    await open("work-budget");
    const oversized = { ...STORYWORLD_DEMO_PROJECT, scenes: Array.from({ length: 257 }, (_, i) => ({ id: `s-${i}`, title: "장면", order: i })) };
    applySettingsText(JSON.stringify(oversized));
    expect(screen.getByRole("alert").textContent).toContain("장면 256개");
  });
  it("reports SQL write failures without claiming a durable save", async () => {
    db.kvSet.mockRejectedValue(new Error("quota"));
    await open("work-quota");
    editProject("아직 보관되지 않은 초안");
    expect(await screen.findByText("저장 실패")).toBeTruthy();
    expect(screen.getByText(/설정을 저장하지 못했어요\. 지금 고친 내용은 이 화면에만 남아 있으니/)).toBeTruthy();
    expect(screen.getByText("아직 보관되지 않은 초안")).toBeTruthy();
    expect(within(screen.getByRole("alert")).getByRole("button", { name: "설정 파일로 저장" })).toBeTruthy();
    expect(saved("work-quota")).toBeNull();
  });
  it("does not save a demo before asynchronous restoration completes", async () => {
    let finish!: (value: string) => void;
    db.kvGet.mockReturnValueOnce(new Promise<string>((resolveRead) => { finish = resolveRead; }));
    render(page("work-delayed"));
    expect(screen.queryByRole("navigation", { name: "스토리월드 랩 섹션" })).toBeNull();
    expect(db.kvSet).not.toHaveBeenCalled();
    await act(async () => {
      finish(JSON.stringify({ version: 1, documentKey: key("work-delayed"), project: { ...STORYWORLD_DEMO_PROJECT, title: "복원된 원본" } }));
    });
    await ready();
    await waitFor(() => expect(saved("work-delayed")?.project.title).toBe("복원된 원본"));
    expect(db.kvSet.mock.calls.every((call) => JSON.parse(String(call[2])).project.title === "복원된 원본")).toBe(true);
  });
  it("preserves corrupt rows and offers retry without writing demo data", async () => {
    db.rows.set(rowKey("work-corrupt"), "{corrupt");
    render(page("work-corrupt"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("저장된 설정을 불러오지 못했어요");
    expect(alert.textContent).toContain("저장된 내용은 그대로 뒀어요");
    expect(db.rows.get(rowKey("work-corrupt"))).toBe("{corrupt");
    expect(db.kvSet).not.toHaveBeenCalled();
    expect(screen.queryByRole("navigation", { name: "스토리월드 랩 섹션" })).toBeNull();
    db.rows.delete(rowKey("work-corrupt"));
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    await ready();
  });
});

describe("Storyworld settings management layer", () => {
  beforeEach(() => {
    db.rows.clear();
    db.kvGet.mockReset().mockImplementation(async (namespace: string, id: string) => db.rows.get(`${namespace}:${id}`) ?? null);
    db.kvSet.mockReset().mockImplementation(async (namespace: string, id: string, value: string) => { db.rows.set(`${namespace}:${id}`, value); });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("항목을 키보드로 찾아보는 동안 현재 입력을 보존하고 선택하면 편집 대상을 바꾼다", async () => {
    await open("work-settings-focus");
    openStoryworldSection("캐릭터·관계", "설정 관리");
    const items = within(screen.getByRole("listbox", { name: "캐릭터 목록" })).getAllByRole("option");
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "편집 중" } });
    items[0]!.focus();
    fireEvent.keyDown(items[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    expect(items[0]!.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByDisplayValue("편집 중")).toBeTruthy();
    fireEvent.click(items[1]!);
    expect(items[1]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(items[1]!, { key: "Home" });
    expect(document.activeElement).toBe(items[0]);
  });

  it("edits a character in the settings form and persists through the draft store", async () => {
    await open("work-settings-edit");
    openStoryworldSection("캐릭터·관계", "설정 관리");
    fireEvent.click(screen.getByRole("option", { name: /하은/ }));
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "하은(본명)" } });
    fireEvent.change(screen.getByLabelText("설명"), { target: { value: "기억 상인 길드의 견습생" } });
    fireEvent.change(screen.getByLabelText("태그 (쉼표로 구분)"), { target: { value: "주인공, 견습생" } });
    fireEvent.click(screen.getByRole("button", { name: /설정 저장/ }));
    await waitFor(() => {
      const project = saved("work-settings-edit")?.project;
      const haeun = project?.characters.find((character: { id: string }) => character.id === "haeun");
      expect(haeun?.name).toBe("하은(본명)");
      expect(haeun?.description).toBe("기억 상인 길드의 견습생");
      expect(haeun?.tags).toEqual(["주인공", "견습생"]);
    });
  });

  it("stores the moving-toon extension profile as data on the character", async () => {
    await open("work-settings-motion");
    openStoryworldSection("캐릭터·관계", "설정 관리");
    fireEvent.click(screen.getByRole("option", { name: /도진/ }));
    fireEvent.change(screen.getByLabelText("등장 리빌 (무빙툰 프리셋)"), { target: { value: "fade-up" } });
    fireEvent.change(screen.getByLabelText("음성 연기 메모"), { target: { value: "낮고 느린 톤" } });
    fireEvent.click(screen.getByRole("button", { name: /설정 저장/ }));
    await waitFor(() => {
      const project = saved("work-settings-motion")?.project;
      const dojin = project?.characters.find((character: { id: string }) => character.id === "dojin");
      expect(dojin?.motion).toMatchObject({ reveal: "fade-up", voiceNote: "낮고 느린 톤" });
    });
    // 렌더 연결이 없다는 경계 고지가 화면에 있다.
    expect(screen.getByText(/렌더에 연결되지 않고 설정 관리용으로만 저장돼요/)).toBeTruthy();
  });

  it("board card edit button jumps to the settings tab with that character selected", async () => {
    await open("work-settings-jump");
    fireEvent.click(screen.getByRole("button", { name: "하은 편집" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("설정 관리");
    expect((screen.getByLabelText("이름") as HTMLInputElement).value).toBe("하은");
  });

  it("장면 카드에서 누른 제목을 설정 관리에서 바로 고칠 수 있다", async () => {
    await open("work-scene-jump");
    fireEvent.click(screen.getByRole("button", { name: "붉은 우산의 주인 편집" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("설정 관리");
    expect((screen.getByLabelText("제목") as HTMLInputElement).value).toBe("붉은 우산의 주인");
  });

  it("adds a new scene from the settings tab and selects it", async () => {
    await open("work-settings-add");
    openStoryworldSection("캐릭터·관계", "설정 관리");
    fireEvent.click(screen.getByRole("button", { name: /장면 4/ }));
    fireEvent.change(screen.getByPlaceholderText("새 장면 이름"), { target: { value: "새벽의 금고" } });
    fireEvent.click(screen.getByRole("button", { name: "장면 추가" }));
    await waitFor(() => {
      const project = saved("work-settings-add")?.project;
      expect(project?.scenes.some((scene: { title: string }) => scene.title === "새벽의 금고")).toBe(true);
    });
    expect((screen.getByLabelText("제목") as HTMLInputElement).value).toBe("새벽의 금고");
  });

  it("universe tab creates a shared world, joins the work and designates a local element", async () => {
    await open("work-universe");
    openStoryworldSection("세계관·복선", "공유 세계관");

    fireEvent.change(await findUniverseNameField(), { target: { value: "아르카나 유니버스" } });
    fireEvent.click(screen.getByRole("button", { name: "공유 세계관 만들기" }));
    expect(await screen.findByText(/아직 멤버가 아니에요/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /이 작품을 멤버로 추가/ }));
    expect(await screen.findByText(/멤버예요\./)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("새 공유 요소 이름"), { target: { value: "공유 주인공" } });
    fireEvent.click(screen.getByRole("button", { name: "공유 요소 추가" }));
    expect(await screen.findByText("공유 주인공")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("이 작품의 캐릭터 요소"), { target: { value: "haeun" } });
    fireEvent.click(screen.getByRole("button", { name: "공유 요소로 지정" }));
    expect(await screen.findByText(/사용 중/)).toBeTruthy();

    const row = db.rows.get(`${STORYWORLD_DRAFT_NAMESPACE}:toonspectrum:storyworld-universes:v1`);
    expect(row).toBeDefined();
    const envelope = JSON.parse(row!) as { payload: string };
    const registry = JSON.parse(envelope.payload) as {
      universes: { members: unknown[]; sharedElements: { usages: unknown[] }[] }[];
    };
    expect(registry.universes[0]?.members).toHaveLength(1);
    expect(registry.universes[0]?.sharedElements[0]?.usages).toHaveLength(1);
  });

  it("continuity tab shows rule-based conflicts, jumps to settings, and records an ignore reason", async () => {
    await open("work-continuity");
    const conflicting = {
      ...STORYWORLD_DEMO_PROJECT,
      id: "authored-continuity",
      facts: [
        ...STORYWORLD_DEMO_PROJECT.facts,
        { id: "vault-open-dup", label: "금고 상태 중복 정의", subjectId: "vault", key: "open", initialValue: true },
      ],
      scenes: [
        ...STORYWORLD_DEMO_PROJECT.scenes,
        {
          id: "scene-ghost",
          title: "유령 지식 장면",
          order: 999,
          participantIds: ["haeun"],
          knowledgeUses: [{ characterId: "dojin", factId: "vault-open" }],
        },
      ],
    };
    applySettingsText(JSON.stringify(conflicting));

    openStoryworldSection("플롯·타임라인", "모순·위험");
    const conflictText = await screen.findByText(/서로 다른 초기값을 선언했어요/);
    expect(screen.getByText(/지식을 사용하지만 장면 참여자에 없어요/)).toBeTruthy();
    const conflictCard = conflictText.closest("article");
    expect(conflictCard).not.toBeNull();
    expect(within(conflictCard!).getByText(/vault-open 초기값/)).toBeTruthy();

    // 정정 동선: 충돌한 사실의 설정 폼으로 바로 이동한다.
    fireEvent.click(within(conflictCard!).getByRole("button", { name: "설정에서 고치기" }));
    expect((await screen.findByLabelText("라벨") as HTMLInputElement).value).toBe("기억 금고가 열린다");

    openStoryworldSection("플롯·타임라인", "모순·위험");
    const conflictAgain = (await screen.findByText(/서로 다른 초기값을 선언했어요/)).closest("article")!;
    fireEvent.click(within(conflictAgain).getByRole("button", { name: "무시" }));
    fireEvent.change(await within(conflictAgain).findByPlaceholderText(/무시 사유/), { target: { value: "초안 단계라 보류" } });
    fireEvent.click(within(conflictAgain).getByRole("button", { name: "무시 확정" }));
    expect(await screen.findByText(/해결·무시됨 1개/)).toBeTruthy();

    const dispositionRow = db.rows.get(
      `${STORYWORLD_DRAFT_NAMESPACE}:toonspectrum:storyworld-issue-dispositions:v1:toonspectrum:storyworld-lab:v1:work:work-continuity`,
    );
    expect(dispositionRow).toBeDefined();
    const envelope = JSON.parse(dispositionRow!) as { payload: string };
    const document = JSON.parse(envelope.payload) as { dispositions: { status: string; note?: string }[] };
    expect(document.dispositions[0]?.status).toBe("ignored");
    expect(document.dispositions[0]?.note).toBe("초안 단계라 보류");
  });
});

describe("Storyworld world board layer", () => {
  beforeEach(() => {
    db.rows.clear();
    db.kvGet.mockReset().mockImplementation(async (namespace: string, id: string) => db.rows.get(`${namespace}:${id}`) ?? null);
    db.kvSet.mockReset().mockImplementation(async (namespace: string, id: string, value: string) => { db.rows.set(`${namespace}:${id}`, value); });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  function applyProject(project: unknown) {
    applySettingsText(JSON.stringify(project));
    openStoryworldSection("플롯·타임라인", "대시보드");
  }

  it("renders the world board above the checkup section with real element cards", async () => {
    const view = await open("work-board");
    const boardTitle = screen.getByRole("heading", { name: "세계관 보드" });
    const checkupTitle = screen.getByRole("heading", { name: "점검 결과" });
    // 2층 구조: 보드가 점검 결과보다 문서 순서상 앞에 있다.
    expect(boardTitle.compareDocumentPosition(checkupTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 요소 카드는 설정에 적힌 그대로다 (데모 프로젝트).
    expect(screen.getByRole("heading", { name: /캐릭터\s*2/ })).toBeTruthy();
    expect(screen.getByText("하은", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText("사라진 동생의 기억 찾기")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /장면\s*4/ })).toBeTruthy();
    expect(screen.getByText("비 내리는 시장", { selector: "strong" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /장소\s*2/ })).toBeTruthy();
    expect(screen.getAllByText("memory-market").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: /사실\s*4/ })).toBeTruthy();
    expect(screen.getByText("도진은 사라진 동생이다")).toBeTruthy();
    // 관계 미니 그래프: 관계 14개가 선으로 그려진다.
    expect(screen.getByRole("img", { name: /세계관 관계 미니 그래프|캐릭터 2·장면 4·장소 2/ })).toBeTruthy();
    expect(view.container.querySelectorAll(".storyworld-board-graph path")).toHaveLength(14);
    // 진단 층은 그대로 아래에 있다.
    expect(screen.getByText("통합 건전성")).toBeTruthy();
  });

  it("filters element cards by kind without touching the graph or checkup", async () => {
    await open("work-board-filter");
    fireEvent.click(screen.getByRole("button", { name: "장면 4" }));
    expect(screen.queryByRole("heading", { name: /캐릭터\s*2/ })).toBeNull();
    expect(screen.getByRole("heading", { name: /장면\s*4/ })).toBeTruthy();
    expect(screen.getByText("붉은 우산의 주인", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText("통합 건전성")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "전체 12" }));
    expect(screen.getByRole("heading", { name: /캐릭터\s*2/ })).toBeTruthy();
  });

  it("shows an onboarding empty state and a start route when the world has no elements", async () => {
    await open("work-board-empty");
    applyProject({ ...STORYWORLD_DEMO_PROJECT, id: "empty-authored", title: "빈 세계", characters: [], facts: [], scenes: [], setupContracts: [], motifs: [] });
    expect(screen.getByRole("heading", { name: "아직 세계관 요소가 없어요" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "세계관 보드" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /설정 파일에서 요소 만들기/ }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("설정 파일");
  });

  it("draws no graph region when elements exist without relations", async () => {
    const view = await open("work-board-norel");
    applyProject({
      ...STORYWORLD_DEMO_PROJECT,
      id: "no-relations",
      title: "관계 없는 세계",
      characters: [{ id: "solo", name: "솔로" }],
      facts: [],
      scenes: [{ id: "only", title: "홀로 있는 장면", order: 1 }],
      setupContracts: [],
      motifs: [],
    });
    expect(screen.getByText("솔로")).toBeTruthy();
    expect(screen.getByText("홀로 있는 장면")).toBeTruthy();
    expect(view.container.querySelector(".storyworld-board-graph")).toBeNull();
    expect(view.container.querySelector(".storyworld-board-note")).toBeNull();
  });

  it("콘티 점검 기준을 펼쳐 항목과 범위를 바꿔도 44px 버튼과 언어별 안내를 유지한다", async () => {
    useI18n.setState({ lang: "ko" });
    await open("work-rea-continuity");
    const bar = screen.getByTestId("storyworld-rea-continuity-bar");
    expect(bar.hasAttribute("data-own-control-size")).toBe(true);
    expect(bar.hasAttribute("open")).toBe(false);
    fireEvent.click(within(bar).getByText("콘티 점검 기준"));
    expect(bar.hasAttribute("open")).toBe(true);
    expect(bar.textContent).not.toMatch(/World Anvil|Campfire|Plottr|Scrivener/iu);

    expect(within(bar).getByRole("group", { name: "점검 항목" })).toBeTruthy();
    expect(within(bar).getByRole("group", { name: "이야기 범위" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "세계관 설정 파일 작업" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Studio 편집기로 돌아가기" }).className).toContain("min-h-11");

    for (const button of Array.from(bar.querySelectorAll("button"))) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("focus-visible:outline-2");
    }

    expect(screen.getByTestId("storyworld-rea-lens-timeline-paradox-guard").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("storyworld-rea-scope-season1-main-arc").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("storyworld-rea-lens-faction-relation-matrix"));
    expect(screen.getByTestId("storyworld-rea-lens-faction-relation-matrix").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("storyworld-rea-lens-timeline-paradox-guard").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("storyworld-rea-status").textContent).toContain("세력 관계");

    fireEvent.click(screen.getByTestId("storyworld-rea-lens-dialogue-45char-pacing"));
    expect(screen.getByTestId("storyworld-rea-lens-dialogue-45char-pacing").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("storyworld-rea-status").textContent).toContain("말풍선 45자");

    fireEvent.click(screen.getByTestId("storyworld-rea-scope-spinoff-multiverse"));
    expect(screen.getByTestId("storyworld-rea-scope-spinoff-multiverse").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("storyworld-rea-scope-season1-main-arc").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("storyworld-rea-status").textContent).toContain("외전·다른 전개");

    fireEvent.click(screen.getByTestId("storyworld-rea-scope-foreshadow-payoff-ledger"));
    expect(screen.getByTestId("storyworld-rea-scope-foreshadow-payoff-ledger").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("storyworld-rea-status").textContent).toContain("복선 회수");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(within(bar).getByRole("group", { name: "Check type" })).toBeTruthy();
    expect(within(bar).getByRole("group", { name: "Story scope" })).toBeTruthy();
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
    act(() => {
      useI18n.setState({ lang: "ko" });
    });
  });
});
