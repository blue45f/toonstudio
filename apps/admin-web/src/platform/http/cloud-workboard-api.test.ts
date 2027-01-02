import { CLOUD_WORKBOARD_JSON_LIMIT, blankTask, emptyBoard } from "@toonstudio/contracts/admin-cloud-workboard";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CLOUD_WORKBOARD_PATH, loadCloudWorkboard, saveCloudWorkboard } from "./cloud-workboard-api";

afterEach(() => { vi.restoreAllMocks(); });

describe("클라우드 작업 관리자 API 어댑터", () => {
  it("GET은 캐시하지 않고 POST는 CSRF·revision·mutationId를 전달한다", async () => {
    const value = { board: emptyBoard(), revision: 0, storedAt: null };
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(value)));
    const signal = new AbortController().signal;
    expect(await loadCloudWorkboard(signal)).toEqual(value);
    expect(fetch.mock.calls[0]).toEqual([CLOUD_WORKBOARD_PATH, expect.objectContaining({ method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal })]);
    const mutationId = "67a2d3ea-8a7f-4b37-9b73-c05bf1cb44a7";
    await saveCloudWorkboard(value.board, 4, mutationId, signal);
    const options = fetch.mock.calls[1]?.[1];
    expect(options).toMatchObject({ method: "POST", credentials: "same-origin", cache: "no-store", signal });
    expect(new Headers(options?.headers).get(TOONSPECTRUM_CSRF_HEADER)).toBe(TOONSPECTRUM_CSRF_HEADER_VALUE);
    expect(JSON.parse(String(options?.body))).toEqual({ board: value.board, expectedRevision: 4, mutationId });
  });
  it("기본값 확장과 서버 감사 이력이 붙은 근접 상한 보드의 모든 작업을 읽는다", async () => {
    const tasks = Array.from({ length: 300 }, (_, index) => ({ ...blankTask(), id: `fixture-${index}`, title: "합성 작업", notes: "x".repeat(index < 200 ? 6000 : 0) }));
    const audit = Array.from({ length: 200 }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, at: "2026-11-18T04:00:00.000Z", taskId: "cloud-workboard-v1", title: "개인 작업 보드 저장", detail: "작업 300개를 저장했습니다. 외부 작업은 실행하지 않았습니다." }));
    const value = { board: { ...emptyBoard(), tasks, audit }, revision: 1, storedAt: "2026-11-18T04:00:00.000Z" };
    const bytes = new TextEncoder().encode(JSON.stringify(value.board, null, 2)).byteLength;
    expect(bytes).toBeGreaterThan(CLOUD_WORKBOARD_JSON_LIMIT);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify(value)));
    expect(await loadCloudWorkboard()).toEqual(value);
  });

  it("형식이 깨진 200 응답을 성공 기록으로 사용하지 않는다", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ board: emptyBoard(), revision: -1, storedAt: null })));
    await expect(loadCloudWorkboard()).rejects.toThrow(/형식/u);
  });
  it("명시적으로 검토한 이력 가져오기만 서버에 이전 모드로 전달한다", async () => {
    const value = { board: emptyBoard(), revision: 1, storedAt: null };
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(value)));
    await saveCloudWorkboard(value.board, 0, "67a2d3ea-8a7f-4b37-9b73-c05bf1cb44a7", undefined, true);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({ importHistory: true, expectedRevision: 0 });
  });
});
