// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emitSession } from "@/domains/auth/public/session/auth-session-state";
import { StudioAiLoraTrainingPanel } from "../ai/StudioAiLoraTrainingPanel";
import { FAL_LORA_TRAINING_MODEL_ID, saveStudioFalApiKey, type StudioLoraFetch } from "../ai/studio-lora-fal";
import { currentStudioLoraAccountScope } from "../ai/studio-lora-job-scope";
import { createStudioLoraJobRecord, saveStudioLoraJobs } from "../ai/studio-lora-training";
import { IllustrationReceiptPanel } from "./IllustrationReceiptPanel";
import { illustrationFalReceiptKey } from "./illustration-fal-queue";
import { cancelIllustrationFalReceipt, queryIllustrationFalReceipt } from "./illustration-fal-recovery";

const actorId = "receipt-owner";
const key = "mock-fal-key";
const requestId = "existing-request";
const queue = "https://queue.fal.run/fal-ai/flux-lora/requests/" + requestId;
const cdn = "https://v3.fal.media/example.png";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";
const json = (value: unknown) => Response.json(value);
const fetchImpl = vi.fn<StudioLoraFetch>();
let scope: string;
function receipt() {
  return { actorId, accountScope: scope, version: 2, requestId, operationId: "previous-operation",
    modelId: "fal-ai/flux-lora/image-to-image" as const, state: "submitted", fingerprint: "a".repeat(64) };
}
function store(overrides: Record<string, unknown> = {}) {
  const row = { ...receipt(), ...overrides };
  localStorage.setItem(illustrationFalReceiptKey(row), JSON.stringify(row));
  return row;
}
function completed() {
  fetchImpl.mockResolvedValueOnce(json({ status: "COMPLETED" }))
    .mockResolvedValueOnce(json({ images: [{ url: cdn, width: 1, height: 1 }] }))
    .mockResolvedValueOnce(new Response(Uint8Array.from(atob(png), char => char.charCodeAt(0)), { headers: { "content-type": "image/png" } }));
}
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); fetchImpl.mockReset();
  emitSession({ user: { id: actorId }, token: null });
  saveStudioFalApiKey(sessionStorage, key);
  const current = currentStudioLoraAccountScope();
  if (!current) throw Error("missing test scope");
  scope = current;
  vi.stubGlobal("fetch", fetchImpl);
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() })));
});
afterEach(() => { cleanup(); emitSession(null); vi.unstubAllGlobals(); });

it("생성 패널에서 한 번 접수한 뒤 닫고 다시 열면 같은 요청을 GET으로만 복구한다", async () => {
  const job = createStudioLoraJobRecord({ id: "model", characterLabel: "캐릭터", triggerWord: "TEST", kind: "character",
    providerRequestId: "training-request", statusUrl: null, responseUrl: null, trainingImageCount: 4, nowIso: new Date().toISOString() });
  saveStudioLoraJobs(localStorage, [{ ...job, accountScope: scope, provider: "fal", providerModelId: FAL_LORA_TRAINING_MODEL_ID,
    status: "completed", lifecycle: null, resultVerifiedAt: new Date().toISOString(), loraFileUrl: "https://v3.fal.media/model.safetensors" }], scope);
  fetchImpl.mockResolvedValueOnce(json({ request_id: requestId })).mockImplementationOnce((_url, init) =>
    new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))));
  const insert = vi.fn();
  const panel = <MemoryRouter><StudioAiLoraTrainingPanel selectedImageSrc={null} onInsertImage={insert} /></MemoryRouter>;
  const first = render(panel);
  fireEvent.change(screen.getByLabelText("만들 장면"), { target: { value: "previous scene" } });
  fireEvent.click(screen.getByRole("button", { name: "학습 모델로 생성 (fal 과금)" }));
  await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
  first.unmount();
  render(panel);
  const query = await screen.findByRole("button", { name: /기존 결과 조회/ });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  completed(); fireEvent.click(query);
  const preview = await screen.findByAltText("복구한 LoRA 이미지");
  expect(preview.getAttribute("src")).toBe("data:image/png;base64," + png);
  expect(fetchImpl.mock.calls.slice(2).map(([url, init]) => [url, init?.method])).toEqual([[queue + "/status", "GET"], [queue, "GET"], [cdn, "GET"]]);
  expect(new Headers(fetchImpl.mock.calls[2][1]?.headers).get("authorization")).toBe("Key " + key);
  expect(new Headers(fetchImpl.mock.calls[4][1]?.headers).has("authorization")).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});

it.each([
  { version: 1 }, { accountScope: "fal:" + "b".repeat(64) }, { state: "submission-unknown" },
  { statusUrl: "https://wrong.invalid/status" }, { modelId: "unverified/model" },
])("소유권·접수·주소를 확인하지 못한 기록에는 요청을 보내지 않는다 %j", async patch => {
  const row = store(patch);
  await expect(queryIllustrationFalReceipt({ actorId, accountScope: scope }, row.operationId)).rejects.toThrow();
  await expect(cancelIllustrationFalReceipt({ actorId, accountScope: scope }, row)).rejects.toThrow();
  expect(fetchImpl).not.toHaveBeenCalled();
});

it("이전 이미지 입력 영수증을 조회하는 중 키가 A→B→A로 바뀌면 늦은 결과를 버린다", async () => {
  store();
  let finish = (_response: Response) => {};
  fetchImpl.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const apply = vi.fn();
  render(<IllustrationReceiptPanel locked={false} onApply={apply} />);
  fireEvent.click(await screen.findByRole("button", { name: /기존 결과 조회/ }));
  await act(async () => {
    saveStudioFalApiKey(sessionStorage, "other-test-key"); saveStudioFalApiKey(sessionStorage, key);
    finish(json({ status: "COMPLETED" }));
  });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("img")).toBeNull();
  expect(apply).not.toHaveBeenCalled();
});

it("조회 도중 영수증이 바뀌면 늦은 상태를 저장하지 않는다", async () => {
  const row = store();
  fetchImpl.mockImplementationOnce(async () => { store({ requestId: "new-id" }); return json({ status: "IN_PROGRESS" }); });
  await expect(queryIllustrationFalReceipt({ actorId, accountScope: scope }, row.operationId)).rejects.toMatchObject({ code: "receipt-conflict" });
  expect(localStorage.getItem(illustrationFalReceiptKey(row))).toContain("new-id");
});

it("결과 조회만으로 적용하지 않고, 미리보기 이후 바뀐 영수증도 원고에 넣지 않는다", async () => {
  store(); completed();
  const apply = vi.fn();
  render(<IllustrationReceiptPanel locked={false} onApply={apply} />);
  fireEvent.click(await screen.findByRole("button", { name: /기존 결과 조회/ }));
  const button = await screen.findByRole("button", { name: /새 레이어로 적용/ });
  expect(apply).not.toHaveBeenCalled();
  store({ requestId: "replacement" });
  fireEvent.click(button);
  await screen.findByText(/접수 기록이 바뀌었어요/);
  expect(apply).not.toHaveBeenCalled();
});

it("CDN의 이미지 바이트와 크기가 맞지 않으면 미리보기를 열지 않는다", async () => {
  const row = store();
  fetchImpl.mockResolvedValueOnce(json({ status: "COMPLETED" })).mockResolvedValueOnce(json({ images: [{ url: cdn, width: 10, height: 1 }] }))
    .mockResolvedValueOnce(new Response(Uint8Array.from(atob(png), c => c.charCodeAt(0))));
  await expect(queryIllustrationFalReceipt({ actorId, accountScope: scope }, row.operationId)).rejects.toMatchObject({ code: "invalid-result" });
  expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "GET", "GET"]);
});

it("원고 패널을 닫고 다시 열면 닫기 전에 시작한 조회 결과가 새 원고에 나타나지 않는다", async () => {
  store();
  let finish = (_response: Response) => {};
  fetchImpl.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const apply = vi.fn();
  const view = render(<IllustrationReceiptPanel key="first" locked={false} onApply={apply} />);
  fireEvent.click(await screen.findByRole("button", { name: /기존 결과 조회/ }));
  view.rerender(<IllustrationReceiptPanel key="second" locked={false} onApply={apply} />);
  await act(async () => finish(json({ status: "COMPLETED" })));
  expect(screen.queryByRole("img")).toBeNull();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(apply).not.toHaveBeenCalled();
});

it("검증한 기존 이미지가 명시적인 적용 한 번으로만 전달된다", async () => {
  store(); completed();
  const apply = vi.fn(async () => {});
  render(<IllustrationReceiptPanel locked={false} onApply={apply} />);
  fireEvent.click(await screen.findByRole("button", { name: /기존 결과 조회/ }));
  const button = await screen.findByRole("button", { name: /새 레이어로 적용/ });
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ dataUrl: "data:image/png;base64," + png, width: 1, height: 1 }), expect.anything());
  expect(fetchImpl).toHaveBeenCalledTimes(3);
});

it.each([["IN_QUEUE", "queued"], ["IN_PROGRESS", "running"]])("진행 중 %s 영수증은 한 번만 읽는다", async (status, state) => {
  const row = store();
  fetchImpl.mockResolvedValue(json({ status }));
  await expect(queryIllustrationFalReceipt({ actorId, accountScope: scope }, row.operationId)).resolves.toMatchObject({ state });
  expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([[queue + "/status", "GET"]]);
});

const cancelName = "제공자 작업 취소";
const queryName = /기존 결과 조회/u;

it.each([
  [200, "OK", "cancelled", "제공자 취소 완료"],
  [202, "CANCELLATION_REQUESTED", "cancel-requested", "취소 요청 접수 · 완료 미확인"],
  [400, "ALREADY_COMPLETED", "completed", "처리 완료"],
  [404, "NOT_FOUND", "not-found", "요청을 찾을 수 없음"],
] as const)("취소 응답 HTTP %i %s를 구분해 이전 영수증에 남긴다", async (status, body, state, label) => {
  const row = store({ legacyMetadata: { note: "keep" } });
  const first = render(<IllustrationReceiptPanel locked={false} />);
  await screen.findByRole("button", { name: cancelName });
  first.unmount();
  render(<IllustrationReceiptPanel locked={false} />);
  const cancel = await screen.findByRole("button", { name: cancelName });
  expect(fetchImpl).not.toHaveBeenCalled();
  fetchImpl.mockResolvedValueOnce(Response.json({ status: body }, { status }));
  fireEvent.click(cancel);
  fireEvent.click(cancel);
  await screen.findByText(label);
  expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(queue + "/cancel", expect.objectContaining({
    method: "PUT", credentials: "omit", redirect: "error", cache: "no-store",
  }));
  const sent = fetchImpl.mock.calls[0]?.[1];
  expect(new Headers(sent?.headers).get("authorization")).toBe("Key " + key);
  expect(sent?.body).toBeUndefined();
  expect(localStorage.getItem(illustrationFalReceiptKey(row))).toContain(JSON.stringify("legacyMetadata"));
  const raw = localStorage.getItem(illustrationFalReceiptKey(row));
  expect(JSON.parse(raw ?? "null")).toMatchObject({ ...row, recoveryState: state });
  expect(screen.queryByRole("button", { name: cancelName })).toBeNull();
  expect(screen.queryByRole("button", { name: queryName }) === null).toBe(state === "cancelled");
});

it("실행 중 취소 요청은 진행 응답 뒤에도 보존하고, 공급자가 취소를 확인하면 확정한다", async () => {
  const row = store();
  const input = { actorId, accountScope: scope };
  fetchImpl.mockResolvedValueOnce(Response.json({ status: "CANCELLATION_REQUESTED" }, { status: 202 }))
    .mockResolvedValueOnce(json({ status: "IN_PROGRESS" }))
    .mockResolvedValueOnce(json({ status: "COMPLETED", error_type: "client_cancelled", error: "Request cancelled" }));
  await cancelIllustrationFalReceipt(input, row);
  await expect(queryIllustrationFalReceipt(input, row.operationId)).resolves.toMatchObject({
    receipt: { recoveryState: "cancel-requested" },
  });
  await expect(queryIllustrationFalReceipt(input, row.operationId)).resolves.toMatchObject({ state: "cancelled" });
  await cancelIllustrationFalReceipt(input, row);
  await queryIllustrationFalReceipt(input, row.operationId);
  expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
    [queue + "/cancel", "PUT"], [queue + "/status", "GET"], [queue + "/status", "GET"],
  ]);
});

it("이미 끝난 요청은 다시 취소하지 않고 기존 결과를 조회할 수 있다", async () => {
  const row = store();
  const input = { actorId, accountScope: scope };
  fetchImpl.mockResolvedValueOnce(Response.json({ status: "ALREADY_COMPLETED" }, { status: 400 }))
    .mockResolvedValueOnce(json({ status: "IN_PROGRESS" }));
  await cancelIllustrationFalReceipt(input, row);
  await expect(queryIllustrationFalReceipt(input, row.operationId)).resolves.toMatchObject({ receipt: { recoveryState: "completed" } });
  await cancelIllustrationFalReceipt(input, row);
  completed();
  await expect(queryIllustrationFalReceipt(input, row.operationId)).resolves.toMatchObject({ state: "completed" });
  expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual(["PUT", "GET", "GET", "GET", "GET"]);
});

it.each(["network", "provider", "malformed"] as const)("취소 확인 실패 %s 뒤에는 기록을 유지하고 자동 재시도하지 않는다", async (failure) => {
  const row = store();
  const receiptKey = illustrationFalReceiptKey(row);
  const before = localStorage.getItem(receiptKey);
  if (failure === "network") fetchImpl.mockRejectedValueOnce(new Error("offline"));
  else if (failure === "provider") fetchImpl.mockResolvedValueOnce(Response.json({ detail: "unavailable" }, { status: 503 }));
  else fetchImpl.mockResolvedValueOnce(new Response("not a queue response"));
  render(<IllustrationReceiptPanel locked={false} />);
  fireEvent.click(await screen.findByRole("button", { name: cancelName }));
  await screen.findByText(/fal 취소 결과를 확인하지 못했어요/u);
  expect(localStorage.getItem(receiptKey)).toBe(before);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  fetchImpl.mockResolvedValueOnce(json({ status: "IN_QUEUE" }));
  fireEvent.click(screen.getByRole("button", { name: queryName }));
  await screen.findByText("대기 중");
  expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual(["PUT", "GET"]);
});

it("화면에 표시된 요청 ID가 다른 요청으로 교체되면 취소를 보내지 않는다", async () => {
  store();
  render(<IllustrationReceiptPanel locked={false} />);
  const cancel = await screen.findByRole("button", { name: cancelName });
  store({ requestId: "replacement" });
  fireEvent.click(cancel);
  await screen.findByText(/접수 기록이 바뀌었어요/u);
  expect(fetchImpl).not.toHaveBeenCalled();
});

it("조회 응답보다 취소 확정이 먼저 도착하면 늦은 GET이 기록을 덮어쓰지 않는다", async () => {
  const row = store();
  const input = { actorId, accountScope: scope };
  let finish = (_response: Response) => {};
  fetchImpl.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(json({ status: "OK" }));
  const query = queryIllustrationFalReceipt(input, row.operationId);
  await cancelIllustrationFalReceipt(input, row);
  const assertion = expect(query).rejects.toMatchObject({ code: "receipt-conflict" });
  finish(json({ status: "IN_PROGRESS" }));
  await assertion;
  expect(localStorage.getItem(illustrationFalReceiptKey(row))).toContain('"recoveryState":"cancelled"');
});

it("취소 응답은 다른 화면에서 확정한 완료 영수증을 덮어쓰지 않는다", async () => {
  const row = store();
  const input = { actorId, accountScope: scope };
  let finish = (_response: Response) => {};
  fetchImpl.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const cancel = cancelIllustrationFalReceipt(input, row);
  completed();
  await queryIllustrationFalReceipt(input, row.operationId);
  const assertion = expect(cancel).rejects.toMatchObject({ code: "receipt-conflict" });
  finish(Response.json({ status: "CANCELLATION_REQUESTED" }, { status: 202 }));
  await assertion;
  expect(localStorage.getItem(illustrationFalReceiptKey(row))).toContain('"recoveryState":"completed"');
});

it.each(["key", "session", "account", "reopen"] as const)("취소 중 %s 범위 변경 뒤 늦은 응답이나 자동 취소가 없다", async (boundary) => {
  const row = store();
  const receiptKey = illustrationFalReceiptKey(row);
  const before = localStorage.getItem(receiptKey);
  let finish = (_response: Response) => {};
  fetchImpl.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<IllustrationReceiptPanel key="first" locked={false} />);
  fireEvent.click(await screen.findByRole("button", { name: cancelName }));
  await act(async () => {
    if (boundary === "key") {
      saveStudioFalApiKey(sessionStorage, "other-test-key");
      saveStudioFalApiKey(sessionStorage, key);
    } else if (boundary === "session") emitSession({ user: { id: actorId }, token: null });
    else if (boundary === "account") {
      emitSession({ user: { id: "another-owner" }, token: null });
      emitSession({ user: { id: actorId }, token: null });
    } else view.rerender(<IllustrationReceiptPanel key="second" locked={false} />);
    finish(json({ status: "OK" }));
  });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(localStorage.getItem(receiptKey)).toBe(before);
  expect(screen.queryByText("제공자 취소 완료")).toBeNull();
});
