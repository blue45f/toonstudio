import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { canonicalStudioServerAiOperationId } from "../workspace/server-ai-client";

import {
  appendScriptDraft,
  createSerialScriptDraftOperationId,
  requestSerialScriptDraft,
  scenarioScenesToScriptLines,
  SERIAL_SCRIPT_DRAFT_MAX_LINE_LENGTH,
  SERIAL_SCRIPT_DRAFT_MAX_LINES,
  type SerialScriptDraftCompleter,
} from "./serial-script-draft";

const SCENES_JSON = JSON.stringify({
  characterDescription: "단발머리 여고생",
  scenes: [
    { beatType: "setup", summary: "등굣길에 두 친구가 다시 만난다", imagePrompt: "아침 골목", dialogue: "민수: 안녕!\n(잠시 정적)" },
    { summary: "", imagePrompt: "비 내리는 옥상, 와이드 컷", dialogue: "(빗소리만 들린다)" },
    { summary: "", imagePrompt: "", dialogue: "(긴 침묵)" },
  ],
});

type ScenarioCodec = typeof import("../workspace/scenario-scenes");

function completer(content: string): SerialScriptDraftCompleter {
  return vi.fn<SerialScriptDraftCompleter>(async () => ({ ok: true, data: { content, provider: "gemini", model: "gemini-flash" } }));
}

describe("연재 스위트 대본 초안 — 장면을 대본 줄로", () => {
  it("화자 대사가 있으면 이름을 줄 맨 앞에, 없으면 장면 요약·그림 묘사·첫 지문 순으로 한 줄씩 만든다", () => {
    const lines = scenarioScenesToScriptLines({
      characterDescription: "",
      scenes: [
        { summary: "등굣길에 두 친구가 다시 만난다", imagePrompt: "아침 골목", dialogue: "(잠시 정적)\n민수: \"안녕!\"" },
        { summary: "", imagePrompt: "비 내리는 옥상", dialogue: "" },
        { imagePrompt: "", dialogue: "(긴 침묵)" },
      ],
    });
    expect(lines).toEqual(['민수: "안녕!" (등굣길에 두 친구가 다시 만난다)', "비 내리는 옥상", "(긴 침묵)"]);
  });

  it("마크다운 기호·번호 머리를 빼고, 줄당 160자·최대 12줄로 자른다", () => {
    const long = "가".repeat(400);
    const lines = scenarioScenesToScriptLines({
      characterDescription: "",
      scenes: [
        { summary: "1. **결투가** `시작된다`", imagePrompt: "", dialogue: "" },
        { summary: long, imagePrompt: "", dialogue: `카엘: ${long}` },
        ...Array.from({ length: 14 }, (_, index) => ({ summary: `장면 ${index + 3}`, imagePrompt: "", dialogue: "" })),
      ],
    });
    expect(lines[0]).toBe("결투가 시작된다");
    expect(lines).toHaveLength(SERIAL_SCRIPT_DRAFT_MAX_LINES);
    for (const line of lines) expect(Array.from(line).length).toBeLessThanOrEqual(SERIAL_SCRIPT_DRAFT_MAX_LINE_LENGTH);
    expect(lines[1]).toMatch(/^카엘: "가+…" \(가+…\)$/u);
  });

  it("붙이기는 기존 대본을 그대로 앞에 두고 끝 공백만 정리한다", () => {
    expect(appendScriptDraft("첫 줄\n둘째 줄\n\n  ", ["새 줄 1", "새 줄 2"])).toBe("첫 줄\n둘째 줄\n새 줄 1\n새 줄 2");
    expect(appendScriptDraft("   \n", ["새 줄"])).toBe("새 줄");
    expect(appendScriptDraft("  들여 쓴 첫 줄", ["새 줄"])).toBe("  들여 쓴 첫 줄\n새 줄");
  });

  it("요청 식별자는 서버 멱등 키 규격을 통과한다", () => {
    const id = createSerialScriptDraftOperationId();
    expect(id.startsWith("serial-script-")).toBe(true);
    expect(canonicalStudioServerAiOperationId(id)).toBe(id);
  });
});

describe("연재 스위트 대본 초안 — 요청 결과", () => {
  it("빈 줄거리는 호출하지 않고 invalid_input을 돌려준다", async () => {
    const complete = completer(SCENES_JSON);
    await expect(requestSerialScriptDraft("  \n ", { complete })).resolves.toEqual({ ok: false, code: "invalid_input" });
    expect(complete).not.toHaveBeenCalled();
  });

  it("장면 코덱 프롬프트로 한 번 호출하고, 코드펜스가 섞인 답도 줄로 바꾸며 만든 곳을 함께 돌려준다", async () => {
    const complete = completer(`설명 문장\n\`\`\`json\n${SCENES_JSON}\n\`\`\``);
    const outcome = await requestSerialScriptDraft("회귀한 황녀의 계약 결혼", {
      complete,
      createOperationId: () => "serial-script-test-0001",
    });
    expect(outcome).toEqual({
      ok: true,
      lines: ['민수: "안녕!" (등굣길에 두 친구가 다시 만난다)', "비 내리는 옥상, 와이드 컷", "(긴 침묵)"],
      provider: "gemini",
      model: "gemini-flash",
    });
    expect(complete).toHaveBeenCalledTimes(1);
    const [request] = vi.mocked(complete).mock.calls[0] ?? [];
    expect(request?.operationId).toBe("serial-script-test-0001");
    expect(request?.user).toContain("회귀한 황녀의 계약 결혼");
    expect(request?.system).toContain("JSON");
  });

  it("호출자의 실패 코드와 현지화된 문구를 그대로 넘긴다", async () => {
    const complete: SerialScriptDraftCompleter = async () => ({ ok: false, code: "login_required", error: "로그인해 주세요." });
    await expect(requestSerialScriptDraft("줄거리", { complete })).resolves.toEqual({
      ok: false,
      code: "login_required",
      error: "로그인해 주세요.",
    });
  });

  it("호출자가 던지면 network_error, 읽을 수 없는 답이나 장면 0개는 parse_error다", async () => {
    const throwing: SerialScriptDraftCompleter = async () => {
      throw new Error("chunk load failed");
    };
    await expect(requestSerialScriptDraft("줄거리", { complete: throwing })).resolves.toEqual({ ok: false, code: "network_error" });
    await expect(requestSerialScriptDraft("줄거리", { complete: completer("그냥 문장") })).resolves.toEqual({ ok: false, code: "parse_error" });
    await expect(requestSerialScriptDraft("줄거리", { complete: completer('{"scenes":[]}') })).resolves.toEqual({ ok: false, code: "parse_error" });
  });

  it("이미 멈춘 요청은 호출하지 않고, 응답 중에 멈추면 결과를 버린다", async () => {
    const stopped = new AbortController();
    stopped.abort();
    const complete = completer(SCENES_JSON);
    await expect(requestSerialScriptDraft("줄거리", { complete, signal: stopped.signal })).resolves.toEqual({ ok: false, code: "cancelled" });
    expect(complete).not.toHaveBeenCalled();

    const midway = new AbortController();
    const slow: SerialScriptDraftCompleter = async () => {
      midway.abort();
      return { ok: true, data: { content: SCENES_JSON, provider: "gemini", model: "gemini-flash" } };
    };
    await expect(requestSerialScriptDraft("줄거리", { complete: slow, signal: midway.signal })).resolves.toEqual({ ok: false, code: "cancelled" });
  });
});

describe("연재 스위트 대본 초안 — 장면 코덱은 요청할 때만 불러온다", () => {
  it("장면 코덱의 값은 정적으로 가져오지 않고 타입만 가져온다", () => {
    const source = readFileSync(new URL("./serial-script-draft.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/import\s*\{[^}]*\}\s*from\s*["']\.\.\/workspace\/scenario-scenes["']/u);
    expect(source).toContain('import type { ScenarioScenesPlan } from "../workspace/scenario-scenes";');
    // 이름 붙인 가져오기만 막으면 이름공간·기본·부수효과 가져오기와 다시 내보내기가 빠져나간다. 코덱을 가리키는
    // 정적 import·export 문은 타입 전용 한 줄뿐이어야 한다.
    const staticCodecStatements = source.match(
      /^[ \t]*(?:import|export)\b(?:[^;'"]*\bfrom)?\s*["']\.\.\/workspace\/scenario-scenes["']/gmu,
    ) ?? [];
    expect(staticCodecStatements).toEqual(['import type { ScenarioScenesPlan } from "../workspace/scenario-scenes"']);
    expect(source).toContain('import("../workspace/scenario-scenes")');
    // `typeof import(...)` 타입 질의만으로는 위 줄이 통과하므로, 값으로 불러오는 동적 import가 있는지도 본다.
    expect(source).toMatch(/=>\s*import\(["']\.\.\/workspace\/scenario-scenes["']\)/u);
    expect(source).toContain("await loadOptionalStudioAiCodec(");
  });

  it("빈 줄거리와 이미 멈춘 요청은 장면 코덱도 불러오지 않는다", async () => {
    const importScenarioCodec = vi.fn<() => Promise<ScenarioCodec>>(() => import("../workspace/scenario-scenes"));
    const complete = completer(SCENES_JSON);
    const stopped = new AbortController();
    stopped.abort();
    await expect(requestSerialScriptDraft("  \n ", { complete, importScenarioCodec })).resolves.toEqual({ ok: false, code: "invalid_input" });
    await expect(requestSerialScriptDraft("줄거리", { complete, importScenarioCodec, signal: stopped.signal })).resolves.toEqual({ ok: false, code: "cancelled" });
    expect(importScenarioCodec).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it("장면 코덱 내려받기 실패는 한 번만 다시 시도하고 AI는 한 번만 부른다", async () => {
    const importScenarioCodec = vi.fn<() => Promise<ScenarioCodec>>()
      .mockRejectedValueOnce(new Error("chunk transport failed"))
      .mockImplementationOnce(() => import("../workspace/scenario-scenes"));
    const complete = completer(SCENES_JSON);
    const outcome = await requestSerialScriptDraft("줄거리", { complete, importScenarioCodec });
    expect(outcome.ok).toBe(true);
    expect(importScenarioCodec).toHaveBeenCalledTimes(2);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("장면 코덱을 끝내 불러오지 못하면 AI를 부르지 않고 network_error를 돌려준다", async () => {
    const importScenarioCodec = vi.fn<() => Promise<ScenarioCodec>>(async () => {
      throw new Error("chunk transport failed");
    });
    const complete = completer(SCENES_JSON);
    await expect(requestSerialScriptDraft("줄거리", { complete, importScenarioCodec })).resolves.toEqual({ ok: false, code: "network_error" });
    expect(importScenarioCodec).toHaveBeenCalledTimes(2);
    expect(complete).not.toHaveBeenCalled();
  });

  it("장면 코덱 불러오기 시간 초과는 다시 시도하지 않고, 불러오기 도구의 현지화 문구를 AI 연결 실패 대신 넘긴다", async () => {
    const timeout = new Error("스토리 편집 도구를 불러오는 시간이 초과됐어요. 다시 시도해 주세요.");
    timeout.name = "TimeoutError";
    const importScenarioCodec = vi.fn<() => Promise<ScenarioCodec>>(async () => {
      throw timeout;
    });
    const complete = completer(SCENES_JSON);
    await expect(requestSerialScriptDraft("줄거리", { complete, importScenarioCodec })).resolves.toEqual({
      ok: false,
      code: "network_error",
      error: timeout.message,
    });
    expect(importScenarioCodec).toHaveBeenCalledTimes(1);
    expect(complete).not.toHaveBeenCalled();
  });

  it("장면 코덱을 기다리다 멈추면 바로 끝내고, 늦게 온 코덱으로 AI를 부르지 않는다", async () => {
    const controller = new AbortController();
    const deferred: { resolve?: (codec: ScenarioCodec) => void } = {};
    const importScenarioCodec = vi.fn(() => new Promise<ScenarioCodec>((resolve) => {
      deferred.resolve = resolve;
    }));
    const complete = completer(SCENES_JSON);
    const pending = requestSerialScriptDraft("줄거리", { complete, importScenarioCodec, signal: controller.signal });
    controller.abort();
    await expect(pending).resolves.toEqual({ ok: false, code: "cancelled" });
    deferred.resolve?.(await import("../workspace/scenario-scenes"));
    await Promise.resolve();
    expect(importScenarioCodec).toHaveBeenCalledTimes(1);
    expect(complete).not.toHaveBeenCalled();
  });
});
