// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { episodeDisplayTitle } from "./story-continuation";
import { appendStudioEpisodeDraft, episodeContinuationSource, episodeSynopsisDraft, readPlannedScripts, scriptFromEpisodePlan } from "./studio-episode-continuation";
import { ensureStudioProjectPlanning, readStudioProjectPlanning, writeStudioProjectPlanning } from "./studio-planning-store";

const project = "episode-planning";
const draft = { title: "2화 · 돌아오는 소리", body: "무전기가 울린다.\n\n해나가 주파수를 바꾼다.\n\n낯선 목소리가 들린다." };
beforeEach(() => localStorage.clear());

describe("다음 화 줄거리 기획", () => {
  it("현재 화 수정과 세 편을 한 번만 쓰고 한 컷짜리 대본과 대사 형식을 그대로 불러온다", () => {
    const current = ensureStudioProjectPlanning(localStorage, project);
    const original = current.plans[0];
    if (!original) throw new Error("첫 기획이 필요합니다.");
    const source = { ...original, synopsis: "주파수가 달라졌다." };
    const drafts = [
      { title: "한 컷", body: "도착했다. 앞을 본다. 문이 열린다.", episodeNumber: 2, targetCutCount: 1 },
      { title: "소리", body: "장면 1 — 골목\n7컷: 서연: “지금\n어디야?”\n\n장면 2 — 골목 끝\n유리: “여기.”", episodeNumber: 3, targetCutCount: 2 },
      { ...draft, episodeNumber: 4, targetCutCount: 40 },
    ];
    const storage = {
      getItem: (key: string) => localStorage.getItem(key), removeItem: (key: string) => localStorage.removeItem(key),
      setItem: vi.fn((key: string, value: string) => localStorage.setItem(key, value)),
    };
    const saved = appendStudioEpisodeDraft(storage, current, source, drafts);
    if (!saved) throw new Error("세 편을 저장하지 못했어요.");
    expect(storage.setItem).toHaveBeenCalledOnce();
    expect(saved.planning.season.revision).toBe(current.season.revision + 1);
    expect(saved.planning.plans[0]).toEqual({ ...source, revision: original.revision + 1 });
    expect(saved.planning.plans[2]?.openingHook).toBe("7컷: 서연: “지금\n어디야?”");
    expect(saved.episodeId).toBe(saved.planning.plans.at(-1)?.episodeId);
    expect(readPlannedScripts(project, 2, true, 3).map(({ script, plan }) => ({
      title: script.title, body: script.body, episodeNumber: plan.episodeNumber, targetCutCount: plan.targetCutCount,
    }))).toEqual(drafts);
    expect(appendStudioEpisodeDraft(storage, current, source, drafts)).toBeNull();
    expect(storage.setItem).toHaveBeenCalledOnce();
  });

  it("중간 화의 분량이나 번호가 틀리면 현재 화 수정도 쓰지 않는다", () => {
    const current = ensureStudioProjectPlanning(localStorage, project);
    const original = current.plans[0];
    if (!original) throw new Error("첫 기획이 필요합니다.");
    const source = { ...original, synopsis: "안전하게 남길 내용" };
    const first = { ...draft, episodeNumber: 2, targetCutCount: 5 };
    const second = { ...draft, episodeNumber: 3, targetCutCount: 8 };
    const cases = [{ episodeNumber: 2 }, { episodeNumber: 5 }, { targetCutCount: 1 }, { targetCutCount: 1.5 },
      { targetCutCount: 181 }, { title: "" }, { body: "장면 1 — 빈 장면" }, { episodeId: "existing" }];
    for (const patch of cases) {
      expect(appendStudioEpisodeDraft(localStorage, current, source, [first, { ...second, ...patch }])).toBeNull();
    }
    expect(readStudioProjectPlanning(localStorage, project)).toEqual(current);
  });

  it("뒷문이 열리는 것과 문이 열리는 것을 다른 사건으로 구분한다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0];
    if (!plan) throw new Error("첫 기획이 필요합니다.");
    const body = scriptFromEpisodePlan({ ...plan, synopsis: "뒷문이 열린다.", turningPoints: ["문이 열린다."] }, true)?.body;
    expect(body).toContain("뒷문이 열린다.");
    expect(body).toMatch(/\n문이 열린다\./u);
  });

  it("목록과 대본에 회차 번호를 한 번만 붙이고 작가가 적어 둔 부제도 유지한다", () => {
    const label = (title: string) => episodeDisplayTitle({ episodeNumber: 2, title });
    expect(label("2화")).toBe("2화");
    expect(label("2화 · 두 번째 편지")).toBe("2화 · 두 번째 편지");
    expect(label("제2화: 마지막 편지")).toBe("제2화: 마지막 편지");
    expect(label("편지")).toBe("2화 · 편지");
    expect(label("20화의 수수께끼")).toBe("2화 · 20화의 수수께끼");
    expect(episodeDisplayTitle({ episodeNumber: 2, title: "Episode 20" }, false)).toBe("Episode 2 · Episode 20");
  });

  it("미리 적은 도입을 먼저 쓰고 편집한 초안만 새 회차에 넣는다", () => {
    const current = ensureStudioProjectPlanning(localStorage, project);
    const source = {
      ...current.plans[0]!, status: "locked" as const, approvedByAssignmentIds: ["approved"],
      characterRefs: ["hana"], cliffhanger: "전원이 꺼진다.",
      hookDesign: { lastSceneQuestion: "살아 있을까?", nextOpening: "무전기가 울린다." },
    };
    const expected = writeStudioProjectPlanning(localStorage, { ...current, plans: [source] });
    expect(episodeContinuationSource(current.season, [source], source).nextOpening).toBe("무전기가 울린다.");
    const saved = appendStudioEpisodeDraft(localStorage, expected, source, draft);
    if (!saved) throw new Error("회차 추가 실패");
    expect(saved.planning.plans[0]).toEqual(source);
    expect(saved.planning.plans[1]).toMatchObject({
      status: "draft", episodeNumber: 2, revision: 1, title: draft.title, synopsis: draft.body, characterRefs: ["hana"],
      openingHook: "무전기가 울린다.", cliffhanger: "낯선 목소리가 들린다.",
      turningPoints: ["해나가 주파수를 바꾼다."], approvedByAssignmentIds: [],
    });
    expect(saved.planning.plans[1]?.hookDesign).toBeUndefined();
    expect(saved.planning.season).toMatchObject({ revision: 2, episodeOrder: [source.episodeId, saved.episodeId], targetEpisodeCount: 2 });
    expect(readStudioProjectPlanning(localStorage, project)).toEqual(saved.planning);
  });

  it("수정한 줄거리와 다음 화를 한 번에 저장하고 앞 화에서 이어 쓸 때도 번호가 겹치지 않는다", () => {
    const current = ensureStudioProjectPlanning(localStorage, project);
    const source = { ...current.plans[0]!, synopsis: "주파수가 달라졌다." };
    const storage = {
      getItem: (key: string) => localStorage.getItem(key),
      setItem: vi.fn((key: string, value: string) => localStorage.setItem(key, value)),
      removeItem: (key: string) => localStorage.removeItem(key),
    };
    const saved = appendStudioEpisodeDraft(storage, current, source, draft);
    if (!saved) throw new Error("회차 추가 실패");
    expect(storage.setItem).toHaveBeenCalledOnce();
    expect(saved.planning.plans[0]).toMatchObject({ ...source, revision: 2 });
    expect(episodeContinuationSource(saved.planning.season, saved.planning.plans, source).number).toBe(3);
    expect(appendStudioEpisodeDraft(storage, current, source, draft)).toBeNull();
    expect(storage.setItem).toHaveBeenCalledOnce();
  });

  it("다른 탭에서 수정했거나 잠긴 시즌이면 이전 내용과 회차 순서를 지킨다", () => {
    const current = ensureStudioProjectPlanning(localStorage, project);
    const locked = writeStudioProjectPlanning(localStorage, { ...current, season: { ...current.season, status: "approved" } });
    for (const expected of [current, locked]) expect(appendStudioEpisodeDraft(localStorage, expected, expected.plans[0]!, draft)).toBeNull();
    expect(readStudioProjectPlanning(localStorage, project)).toEqual(locked);
  });

  it("기획에 적은 장면의 장소와 시간을 대본으로 가져오고 도입과 마무리를 중복하지 않는다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const synopsis = "장면 1 — 교실 · 오후\n문이 열린다.\n\n장면 2 — 복도 · 저녁\n불이 꺼진다.";
    const script = scriptFromEpisodePlan({ ...plan, synopsis, openingHook: "문이 열린다.", turningPoints: [], cliffhanger: "불이 꺼진다." }, true);
    expect(script?.body).toBe(synopsis);
    expect(script?.episodeId).toBe(plan.episodeId);
  });

  it.each(["", "낯선 목소리가 들린다.", "해나가 무전기를 꺼낸다. 낯선 목소리가 들린다."])(
    "도입 없이 사건만 정해도 대본의 마지막 줄에 마무리가 한 번만 온다 (줄거리 '%s')",
    synopsis => {
      const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
      const turningPoints = ["해나가 주파수를 맞춘다.", "잡음이 사라진다."];
      const cliffhanger = "낯선 목소리가 들린다.";
      const script = scriptFromEpisodePlan({ ...plan, synopsis, turningPoints, cliffhanger }, true);
      const opening = synopsis.startsWith("해나가") ? ["해나가 무전기를 꺼낸다."] : [];
      expect(script?.body.split("\n").filter(line => line && !line.startsWith("장면 "))).toEqual([...opening, ...turningPoints, cliffhanger]);
    },
  );

  it.each([" ", "\n", "\n\n"])("줄거리에 일부만 적은 핵심 사건을 원래 순서대로 한 번씩 옮긴다 (구분 %j)", separator => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const openingHook = "해나가 무전기를 꺼낸다.";
    const turningPoints = ["해나가 주파수를 맞춘다.", "잡음이 사라진다.", "지후가 신호를 보낸다."];
    const cliffhanger = "낯선 목소리가 들린다.";
    for (let mask = 0; mask < 2 ** turningPoints.length; mask++) {
      const included = turningPoints.filter((_, i) => mask & (1 << i));
      const synopsis = [openingHook, ...included, cliffhanger].join(separator);
      const script = scriptFromEpisodePlan({ ...plan, synopsis, openingHook, turningPoints, cliffhanger }, true);
      const text = script?.body.replace(/^장면 [^\n]+\n/gmu, "").replace(/\s+/gu, " ");
      expect(text, synopsis).toBe([openingHook, ...turningPoints, cliffhanger].join(" "));
    }
  });

  it("두 문장으로 적은 사건을 장면으로 나눈 뒤에도 다시 넣지 않는다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const turningPoints = ["해나가 주파수를 맞춘다. 잡음이 사라진다."];
    const synopsis = "불이 꺼진다. 해나가 주파수를 맞춘다. 잡음이 사라진다. 낯선 목소리가 들린다.";
    const script = scriptFromEpisodePlan({ ...plan, synopsis, turningPoints }, true);
    expect(script?.body.replace(/^장면 [^\n]+\n/gmu, "").replace(/\s+/gu, " ")).toBe(synopsis);
  });

  it("장소를 적은 장면에서는 사건이 포함된 문장을 자르거나 장면 제목을 바꾸지 않는다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const synopsis = "장면 1 — 지하 통제실\n불이 꺼진다. 마침내 잡음이 사라진다.\n\n장면 2 — 옥상\n지후가 안테나를 접는다.";
    const turningPoints = ["해나가 주파수를 맞춘다.", "잡음이 사라진다.", "낯선 목소리가 들린다."];
    const script = scriptFromEpisodePlan({ ...plan, synopsis, openingHook: "불이 꺼진다.", turningPoints, cliffhanger: "지후가 안테나를 접는다." }, true);
    expect(script?.body).toBe("장면 1 — 지하 통제실\n불이 꺼진다.\n해나가 주파수를 맞춘다.\n마침내 잡음이 사라진다.\n낯선 목소리가 들린다.\n\n장면 2 — 옥상\n지후가 안테나를 접는다.");
  });

  it("도입이나 마무리를 따로 덧붙일 때 그 안의 표현을 줄거리에 있던 사건으로 오해하지 않는다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const openingHook = "녹음 속에서 잡음이 사라진다.";
    const cliffhanger = "지후의 방에서도 불이 꺼진다.";
    const turningPoints = ["해나가 주파수를 맞춘다.", "잡음이 사라진다.", "지후가 신호를 보낸다.", "불이 꺼진다."];
    for (const synopsis of ["", "지후가 신호를 보낸다."]) {
      const script = scriptFromEpisodePlan({ ...plan, openingHook, synopsis, turningPoints, cliffhanger }, true);
      expect(script?.body.split("\n").filter(line => line && !line.startsWith("장면 ")))
        .toEqual([openingHook, ...turningPoints, cliffhanger]);
    }
  });

  it("줄거리에 마무리만 적고 그 일부를 사건에도 적었을 때 빠진 사건이 결말을 밀어내지 않는다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const cliffhanger = "마침내 잡음이 사라진다.";
    const turningPoints = ["잡음이 사라진다.", "해나가 볼륨을 높인다."];
    const script = scriptFromEpisodePlan({ ...plan, synopsis: cliffhanger, turningPoints, cliffhanger }, true);
    expect(script?.body.split("\n").filter(line => line && !line.startsWith("장면 ")))
      .toEqual(["해나가 볼륨을 높인다.", cliffhanger]);
  });

  it("앞 장면이 마무리로 끝나면 제목에만 있는 사건 앞의 빠진 사건을 결말 뒤에 두지 않는다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const synopsis = "장면 1 — 교실\n낯선 목소리가 들린다.\n\n장면 2 — 신호의 도착\n수화기가 울린다.";
    const turningPoints = ["해나가 송신기를 찾는다.", "신호의 도착"];
    const script = scriptFromEpisodePlan({
      ...plan, synopsis, turningPoints, cliffhanger: "낯선 목소리가 들린다.",
    }, true);
    const lines = script?.body.split("\n").filter(line => line && !line.startsWith("장면 ")) ?? [];
    expect(lines.indexOf("해나가 송신기를 찾는다.")).toBeLessThan(lines.lastIndexOf("낯선 목소리가 들린다."));
  });

  it("장면 제목에 쓴 사건은 본문에 반복하지 않고 그 앞뒤의 사건만 보충한다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const synopsis = "장면 1 — 교실\n불이 꺼진다.\n\n장면 2 — 신호의 도착\n수화기가 울린다.";
    const turningPoints = ["해나가 송신기를 찾는다.", "신호의 도착", "지후가 전화를 받는다."];
    const script = scriptFromEpisodePlan({ ...plan, synopsis, turningPoints }, true);
    expect(script?.body.replace(/^장면 \d+ — /gmu, "").replace(/\n+/gu, " "))
      .toBe("교실 불이 꺼진다. 해나가 송신기를 찾는다. 신호의 도착 수화기가 울린다. 지후가 전화를 받는다.");
  });

  it("다음 장면 제목에서 사건을 찾아도 빠진 사건은 이전 장면의 결말보다 앞에 놓는다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const cliffhanger = "신호가 끊긴다.";
    const turningPoints = ["해나가 주파수를 바꾼다.", "마지막 구조 신호"];
    for (const intro of ["", "지후가 무전기를 켠다. "]) {
      const synopsis = `장면 1 — 등대\n${intro}${cliffhanger}\n\n장면 2 — 마지막 구조 신호\n누군가 창을 두드린다.`;
      const script = scriptFromEpisodePlan({ ...plan, synopsis, openingHook: "", cliffhanger, turningPoints }, true);
      expect(script?.body.replace(/^장면 \d+ — /gmu, "").replace(/\n+/gu, " "))
        .toBe(`등대 ${intro}해나가 주파수를 바꾼다. 신호가 끊긴다. 마지막 구조 신호 누군가 창을 두드린다.`);
    }
  });

  it("방금 추가한 사건 속 표현과 같은 후속 사건을 빠뜨리지 않는다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const turningPoints = ["복도에서 불이 켜진다.", "해나가 방에 들어선다.", "불이 켜진다."];
    const script = scriptFromEpisodePlan({ ...plan, synopsis: "해나가 방에 들어선다.", turningPoints }, true);
    expect(script?.body.split("\n").filter(line => line && !line.startsWith("장면 "))).toEqual(turningPoints);
  });

  it("구두점 없는 한 문장 앞절과 따옴표·마침표가 붙은 결말, 따로 붙은 도입 뒤 장면에서도 빠진 사건을 결말 바로 앞에 둔다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    // (a) 구두점 없는 단일 문장 앞절("해나가 들어섰다 그리고 불이 꺼진다.")에서 앞 절/도입보다 앞에 끌어오지 않는다.
    const unpunctuated = scriptFromEpisodePlan({
      ...plan,
      openingHook: "해나가 들어섰다",
      synopsis: "해나가 들어섰다 그리고 불이 꺼진다.",
      turningPoints: ["지후가 문을 잠근다."],
      cliffhanger: "불이 꺼진다.",
    }, true);
    expect(unpunctuated?.body.split("\n").filter(line => line && !line.startsWith("장면 ")))
      .toEqual(["해나가 들어섰다 그리고", "지후가 문을 잠근다.", "불이 꺼진다."]);

    // (b) 따옴표·마침표가 붙은 결말과 end 문자열의 문장부호 차이도 뒤쪽 결말로 맞춰 그 앞에 넣는다.
    const quotedBody = scriptFromEpisodePlan({
      ...plan,
      openingHook: "",
      synopsis: "해나가 복도에 멈춰 선다.\n“문이 열린다.”",
      turningPoints: ["전기가 나간다."],
      cliffhanger: "문이 열린다",
    }, true);
    expect(quotedBody?.body.split("\n").filter(line => line && !line.startsWith("장면 ")))
      .toEqual(["해나가 복도에 멈춰 선다.", "전기가 나간다.", "“문이 열린다.”"]);

    const punctuatedEnd = scriptFromEpisodePlan({
      ...plan,
      openingHook: "",
      synopsis: "장면 1 — 교실\n문이 열린다. 해나가 고개를 든다.\n\n장면 2 — 복도\n문이 열린다",
      turningPoints: ["전기가 나간다."],
      cliffhanger: "문이 열린다.",
    }, true);
    expect(punctuatedEnd?.body).toBe(
      "장면 1 — 교실\n문이 열린다. 해나가 고개를 든다.\n\n장면 2 — 복도\n전기가 나간다.\n문이 열린다",
    );

    // (c) 모든 사건이 빠지고 도입이 앞에 따로 붙었어도 뒤 장면의 결말 앞(같은 장면 안)에 넣는다.
    const missingAllWithOpening = scriptFromEpisodePlan({
      ...plan,
      openingHook: "새벽 공기가 차갑다.",
      synopsis: "장면 1 — 옥상\n지후가 안테나를 잡는다.\n불이 꺼진다.",
      turningPoints: ["해나가 무전기를 켠다.", "주파수가 맞춰진다."],
      cliffhanger: "불이 꺼진다.",
    }, true);
    expect(missingAllWithOpening?.body).toBe(
      "장면 1 — 도입\n새벽 공기가 차갑다.\n\n장면 2 — 옥상\n지후가 안테나를 잡는다.\n해나가 무전기를 켠다.\n주파수가 맞춰진다.\n불이 꺼진다.",
    );
  });

  it.each([
    ["지우: “돌아보지 마!”", "돌아보지 마."],
    ["지우：「돌아보지 마」", "돌아보지 마"],
    ["지우: 돌아보지 마.", "돌아보지 마."],
    ["“거기 멈춰. 돌아보지 마!”", "돌아보지 마!"],
    ["지우: 「멈춰.\n돌아보지 마!」", "돌아보지 마."],
    ['Jiwoo: "Wait. Don’t turn around!"', "Don’t turn around."],
  ])("마무리 훅과 겹치는 마지막 대사 '%s' 앞에만 빠진 사건을 넣는다", (dialogue, cliffhanger) => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const openingHook = "복도에서 발소리가 난다.";
    const turningPoints = ["안테나에 전기가 흐른다.", "해나가 무전기를 꺼낸다."];
    const script = scriptFromEpisodePlan({
      ...plan, openingHook, synopsis: `장면 1 — 등대\n${dialogue}`, turningPoints, cliffhanger,
    }, true);
    expect(script?.body).toBe(`장면 1 — 도입\n${openingHook}\n\n장면 2 — 등대\n${turningPoints.join("\n")}\n${dialogue}`);
  });

  it.each(["뒷문이 열린다!", "뒷문이 열린다."])("'%s' 속 낱말의 일부를 마무리 훅으로 보지 않는다", phrase => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const dialogue = `지우: “${phrase}”`;
    const cliffhanger = "문이 열린다.";
    const script = scriptFromEpisodePlan({ ...plan, synopsis: dialogue, turningPoints: [], cliffhanger }, true);
    expect(script?.body).toBe(`장면 1 — 도입\n${dialogue}\n\n장면 2 — 마무리\n${cliffhanger}`);
  });

  it("대사에 적은 사건을 찾아도 화자와 여러 문장으로 된 대사를 함께 둔다", () => {
    const plan = ensureStudioProjectPlanning(localStorage, project).plans[0]!;
    const dialogue = "해나: “들려? 수신 성공! 이제 돌아가자.”";
    const action = "작은 불빛이 깜빡인다.";
    const cliffhanger = "무전기에서 다른 목소리가 들린다.";
    for (const turningPoints of [["수신 성공!"], [action, "수신 성공!"]]) {
      const script = scriptFromEpisodePlan({ ...plan, synopsis: dialogue, turningPoints, cliffhanger }, true);
      expect(script?.body.split("\n").filter(line => line && !line.startsWith("장면 ")))
        .toEqual(turningPoints.length === 1 ? [dialogue, cliffhanger] : [action, dialogue, cliffhanger]);
    }
  });

  it("줄거리 편집으로 넘길 때 제목 줄만 빼고 사건과 대사를 보존한다", () => {
    const body = "장면 1 — 교실\n그가 돌아온다.\n“잠깐!”\n\n장면 2 — 복도\n발자국이 멈춘다.";
    expect(episodeSynopsisDraft({ ...draft, body }).body).toBe("그가 돌아온다.\n“잠깐!”\n\n발자국이 멈춘다.");
  });
});
