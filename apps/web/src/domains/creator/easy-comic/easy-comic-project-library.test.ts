// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  addComicPanel, createStarterEasyComicProject, exportEasyComicJson, switchProjectFormat,
} from "./easy-comic-director";
import {
  easyComicLibraryKey, parseEasyComicLibrary, readEasyComicLibrary, saveEasyComicProject,
  type EasyComicLibraryStorage,
} from "./easy-comic-project-library";
import { parseEasyComicProjectJson, validateEasyComicProject } from "./easy-comic-project-schema";

function memory() {
  const data = new Map<string, string>();
  const storage: EasyComicLibraryStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
  return { storage, data };
}

describe("쉬운 만화 작품 보존 경계", () => {
  it("기존 JSON 저장 형식의 컷·외형·필터를 가져오고 파생 프롬프트만 다시 계산한다", () => {
    const sample = createStarterEasyComicProject();
    const first = sample.panels[0];
    if (!first) throw Error("예시 컷 없음");
    const project = {
      ...sample,
      panels: [{
        ...first, cssFilter: "blur(2px) brightness(125%) hue-rotate(-15deg)",
        filterValues: { blurPx: 2, brightnessPct: 25, contrastPct: 0, saturatePct: 0, hueDeg: -15 },
      }, ...sample.panels.slice(1)],
    };
    const restored = parseEasyComicProjectJson(exportEasyComicJson(project));
    expect(restored).toEqual(validateEasyComicProject(project));
    expect(restored.panels[0]?.filterValues?.blurPx).toBe(2);
  });

  it("알 수 없는 필드·위험한 필터·누락된 캐릭터 참조를 조용히 버리지 않는다", () => {
    const project = createStarterEasyComicProject();
    const first = project.panels[0];
    if (!first) throw Error("예시 컷 없음");
    expect(() => validateEasyComicProject({ ...project, futureLayerData: {} })).toThrow("invalid");
    expect(() => validateEasyComicProject({ ...project, panels: [{ ...first, cssFilter: "url(https://example.com/filter)" }] })).toThrow("invalid");
    expect(() => validateEasyComicProject({ ...project, panels: [{ ...first, cssFilter: "blur(999999px)" }] })).toThrow("invalid");
    expect(() => validateEasyComicProject({ ...project, panels: [{
      ...first, cast: [{ characterId: "missing", slot: "left", expression: "calm", pose: "stand" }],
    }] })).toThrow("invalid");
    expect(() => validateEasyComicProject({ ...project, panels: [first, first] })).toThrow("invalid");
    expect(() => parseEasyComicProjectJson('{"schema":"unknown","project":{}}')).toThrow("invalid");
  });

  it("계정별 키를 나누고 오래된 revision이 최신 원고를 덮어쓰지 못하게 한다", async () => {
    const { storage, data } = memory();
    const project = createStarterEasyComicProject();
    await saveEasyComicProject("author", project, "학교", null, () => true, storage);
    await saveEasyComicProject("author", { ...project, title: "새 제목" }, "학교", 1, () => true, storage);
    const latest = data.get(easyComicLibraryKey("author"));
    await expect(saveEasyComicProject("author", { ...project, title: "오래된 제목" }, "", 1, () => true, storage)).rejects.toMatchObject({ code: "conflict" });
    expect(data.get(easyComicLibraryKey("author"))).toBe(latest);
    expect((await readEasyComicLibrary(null, () => true, storage)).entries).toHaveLength(0);
    expect((await readEasyComicLibrary("another", () => true, storage)).entries).toHaveLength(0);
    expect(easyComicLibraryKey(null)).not.toBe(easyComicLibraryKey("guest"));
  });

  it("동시 저장한 서로 다른 작품을 보존하고 최대 개수를 넘겨도 과거 작품을 삭제하지 않는다", async () => {
    const { storage, data } = memory();
    const sample = createStarterEasyComicProject();
    await Promise.all(["a", "b"].map(id => saveEasyComicProject("actor", { ...sample, id }, "", null, () => true, storage)));
    expect((await readEasyComicLibrary("actor", () => true, storage)).entries.map(entry => entry.project.id).sort()).toEqual(["a", "b"]);
    const entries = Array.from({ length: 100 }, (_, index) => ({
      project: { ...sample, id: "saved-" + index }, folder: "", revision: 1, updatedAt: "2026-12-10T00:00:00.000Z",
    }));
    const raw = JSON.stringify({ version: 1, activeProjectId: "saved-0", entries });
    data.set(easyComicLibraryKey("full"), raw);
    await expect(saveEasyComicProject("full", { ...sample, id: "new-work" }, "", null, () => true, storage)).rejects.toMatchObject({ code: "full" });
    expect(data.get(easyComicLibraryKey("full"))).toBe(raw);
  });

  it("손상된 저장 기록을 빈 목록으로 덮어쓰지 않고 readback 실패를 성공으로 표시하지 않는다", async () => {
    const { storage, data } = memory();
    const key = easyComicLibraryKey(null);
    data.set(key, "{broken");
    await expect(saveEasyComicProject(null, createStarterEasyComicProject(), "", null, () => true, storage)).rejects.toMatchObject({ code: "invalid" });
    expect(data.get(key)).toBe("{broken");
    const discardWrites: EasyComicLibraryStorage = { getItem: () => null, setItem: () => undefined };
    await expect(saveEasyComicProject(null, createStarterEasyComicProject(), "", null, () => true, discardWrites)).rejects.toMatchObject({ code: "unavailable" });
    expect(() => parseEasyComicLibrary(JSON.stringify({ version: 1, activeProjectId: "missing", entries: [] }))).toThrow("invalid");
  });

  it("비동기 읽기 동안 계정이 바뀌면 기록을 새로 쓰지 않는다", async () => {
    let current = true;
    let reads = 0;
    let writes = 0;
    const storage: EasyComicLibraryStorage = {
      async getItem() { reads += 1; current = false; return null; },
      setItem() { writes += 1; },
    };
    await expect(saveEasyComicProject("old", createStarterEasyComicProject(), "", null, () => current, storage)).rejects.toMatchObject({ code: "auth-changed" });
    expect(reads).toBe(1);
    expect(writes).toBe(0);
  });

  it("작은 규격으로 전환할 때 초과한 컷을 잘라 버리지 않는다", () => {
    let project = createStarterEasyComicProject("vertical-scroll");
    project = addComicPanel(project);
    expect(project.panels).toHaveLength(7);
    expect(switchProjectFormat(project, "two-cut-dialogue")).toBe(project);
  });
});
