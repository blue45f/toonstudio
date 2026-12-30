import { describe, expect, it } from "vitest";
import { createScriptRecovery } from "./recovered-script";
import { groupImageFiles, type PageGrouping } from "./reference-image-groups";
import { prepareScriptComparison } from "./script-comparison";
import { nextEmptyPanel } from "./script-markers";

function group(names: string[], mode: PageGrouping = "numbered", ko = true) {
  return groupImageFiles(names.map(name => ({ name })), mode, ko);
}

describe("파일 이름으로 여러 화의 쪽 순서 정하기", () => {
  it("회차와 쪽을 각각 숫자로 정렬하고, 작품명과 확장자, 분해형 한글을 구분한다", () => {
    const first = "새벽_제8화_1장.png".normalize("NFD");
    const input = ["새벽_EP.10-page03.JPEG", "새벽_8화-02.jpg", "새벽_9화.webp", first, "새벽_EP10-1.webp"];
    const plan = group(input);
    if ("error" in plan) throw new Error(plan.file);
    expect(plan.numbers).toEqual([8, 9, 10]);
    expect(plan.groups.map(bundle => bundle.title)).toEqual(["8화", "9화", "10화"]);
    expect(plan.groups.map(bundle => bundle.files.map(file => file.name))).toEqual([
      [first, "새벽_8화-02.jpg"], ["새벽_9화.webp"], ["새벽_EP10-1.webp", "새벽_EP.10-page03.JPEG"],
    ]);
    expect(plan.groups.map(bundle => bundle.incomplete)).toEqual([false, false, true]);
    expect(input[0]).toBe("새벽_EP.10-page03.JPEG");
    expect(group(["EP. 7-p01.png", "Episode 7-02p.jpg"], "numbered", false)).toMatchObject({
      numbers: [7], groups: [{ title: "Ep. 7", incomplete: false }],
    });
  });

  it("한 묶음과 파일별 한 화는 기존처럼 이름에 들어간 숫자 순서를 따른다", () => {
    const files = ["10.png", "2.jpg"];
    expect(group(files, "together")).toEqual({ groups: [{ title: "한 화로 묶은 원고", files: [{ name: "2.jpg" }, { name: "10.png" }] }] });
    expect(group(files, "separate")).toMatchObject({ groups: [{ title: "2.jpg" }, { title: "10.png" }] });
    expect(group([])).toEqual({ groups: [] });
  });

  it.each([
    ["8화-01.png", "8화-1.jpg", "duplicate"], ["8화.png", "8화-02.jpeg", "unnumbered"],
    ["8화-02.jpeg", "8화.png", "unnumbered"], ["아침-8화-1.png", "저녁-8화-2.png", "work"],
    ["8화-1.png", "9화-0.png", "name"], ["8화.png", "9화-10화-01.png", "name"],
    ["8화-01.png", "003.png", "name"], ["ep8.jpg", "ep0.jpg", "name"],
    ["EP8.png", "EP99999-02.png", "name"], ["8화-01.png", "8화-01(2).jpg", "name"],
  ])("%s와 %s를 임의로 묶지 않는다", (a, b, error) => {
    expect(group([a, b])).toEqual({ error, file: b });
  });

  it("1~100장 사이에서 역순 입력과 건너뛴 회차 번호에도 원래 파일을 한 번씩만 쓴다", () => {
    for (let n = 1; n <= 100; n++) {
      const original = Array.from({ length: n }, (_, i) => ({ name: `${11 + 2 * Math.floor(i / 4)}화-${i % 4 + 1}.png` }));
      const reversed = [...original].reverse();
      const result = groupImageFiles(reversed, "numbered", true);
      if ("error" in result) throw new Error(result.file);
      expect(result.groups).toHaveLength(Math.ceil(n / 4));
      expect(result.groups.every(bundle => !bundle.incomplete)).toBe(true);
      const files = result.groups.flatMap(bundle => bundle.files);
      expect(files).toHaveLength(n);
      expect(files.every((file, i) => file === original[i])).toBe(true);
      expect(reversed[0]).toBe(original.at(-1));
    }
  });

  it("편수가 같아도 대본의 회차가 다르거나 순서가 다르면 대조하지 않는다", () => {
    const a = "제 8화 늦은 밤\n1컷 지우: 기다려!";
    const b = "Ep. 10\n1컷 하은: 기다려!";
    expect(prepareScriptComparison(a + "\n" + b, [8, 10], true)).toHaveProperty("session");
    expect(prepareScriptComparison(a + "\n" + b, [8, 9], true)).toEqual({ error: "order" });
    expect(prepareScriptComparison(b + "\n" + a, [8, 10], false)).toEqual({ error: "order" });
    expect(prepareScriptComparison(a, [8, 10], true)).toEqual({ error: "count" });
    expect(prepareScriptComparison(b + "\n" + a, 2, true)).toHaveProperty("session");
  });

  it("대본 복원과 빈 컷 이동은 원본 회차 번호를 유지한다", () => {
    const copy = createScriptRecovery();
    copy.read(0, 1, "여기야");
    copy.read(1, 2, "기다려");
    const result = copy.finish([1, 2], true, undefined, [8, 10]);
    if ("error" in result) throw new Error(result.error);
    expect(result.text).toBe("8화\n1컷\n“여기야”\n10화\n1컷\n2컷\n“기다려”");
    expect(nextEmptyPanel(result.text, 0)).toMatchObject({ episode: 10, panel: 1 });
    expect(copy.finish([1, 2], false, undefined, [8, 10])).toMatchObject({ text: "Ep. 8\nPanel 1\n“여기야”\nEp. 10\nPanel 1\nPanel 2\n“기다려”" });
    for (const numbers of [[1], [8, 8], [10, 8], [1, 10000], [1, 1.5], [0, 2]]) {
      expect(copy.finish([1, 2], true, undefined, numbers)).toEqual({ error: "panels" });
    }
  });
});
