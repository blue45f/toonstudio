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
import { queryIllustrationFalReceipt } from "./illustration-fal-recovery";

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
    modelId: "fal-ai/flux-lora/image-to-image", state: "submitted", fingerprint: "a".repeat(64) };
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
