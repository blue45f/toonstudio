// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useI18n } from "@/shared/lib/i18n";
import { currentStudioLoraAccountScope } from "./studio-lora-job-scope";
import { STUDIO_LORA_JOBS_STORAGE_KEY, studioLoraJobsStorageKey } from "./studio-lora-job-storage";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  browserStudioFalSessionStorage,
  saveStudioFalApiKey,
  type StudioLoraFetch,
} from "./studio-lora-fal";
import {
  browserStudioLoraJobStorage,
  buildStudioLoraGenerationPrompt,
  createStudioLoraJobRecord,
  findCompletedStudioStyleModel,
  listCompletedStudioStyleModels,
  loadStudioLoraJobs,
  saveStudioLoraJobs,
  type StudioLoraTrainingJob,
  validateStudioStyleTrainingDataset,
} from "./studio-lora-training";
import { StudioAiLoraTrainingPanel } from "./StudioAiLoraTrainingPanel";

// 키 없는 안내의 무료 참조 경로 표시는 서버 무료 이미지 상태 훅만 본다(캐릭터 일관성 패널과 같은 훅).
const server = vi.hoisted(() => ({ status: null as unknown }));
vi.mock("../workspace/server-ai-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../workspace/server-ai-client")>()),
  useStudioServerFreeImageStatus: () => server.status,
}));

const FREE_READY_STATUS = {
  configured: true,
  model: "free-image",
  width: 1024,
  height: 1024,
  userDailyLimit: 20,
  references: { configured: true, model: "free-reference", maxReferences: 4, maxEdge: 512 },
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function seedKey() {
  const storage = browserStudioFalSessionStorage();
  if (storage) saveStudioFalApiKey(storage, "fal-test-key");
}

function seedCompletedJob(): StudioLoraTrainingJob {
  const job: StudioLoraTrainingJob = {
    ...createStudioLoraJobRecord({
      id: "lora-req-done",
      characterLabel: "주인공 하루",
      triggerWord: "haru",
      kind: "character",
      providerRequestId: "req-done",
      statusUrl: null,
      responseUrl: null,
      trainingImageCount: 6,
      nowIso: "2026-10-06T00:00:00.000Z",
    }),
    status: "completed",
    resultVerifiedAt: "2026-10-06T00:00:00.000Z",
    loraFileUrl: "https://cdn.example/haru.safetensors",
  };
  saveStudioLoraJobs(browserStudioLoraJobStorage(), [job]);
  return job;
}

/**
 * 예전 키 없는 '기본 화풍 엔진'이 남긴 형태의 기록(로컬 의사 주소·lora-local-/local- ID)을 그대로 심는다.
 * 키를 넣기 전에 부르면 전역 원장에, 넣은 뒤에 부르면 현재 계정 원장에 쓴다(others는 같은 원장에 함께 둔다).
 */
function seedLegacyBuiltinJob(...others: StudioLoraTrainingJob[]): void {
  const legacy: StudioLoraTrainingJob = {
    ...createStudioLoraJobRecord({
      id: "lora-local-x-4",
      characterLabel: "무협 수묵체",
      triggerWord: "muhyup",
      kind: "style",
      providerRequestId: "local-x-4",
      statusUrl: null,
      responseUrl: null,
      trainingImageCount: 4,
      nowIso: "2026-11-01T00:00:00.000Z",
    }),
    status: "completed",
    loraFileUrl: "lora://builtin-style/x.safetensors",
  };
  saveStudioLoraJobs(browserStudioLoraJobStorage(), [legacy, ...others]);
}

function renderPanel(
  fetchImpl?: StudioLoraFetch,
  onInsertImage = vi.fn(),
  routes: { onShowCharacterConsistency?: () => void; onOpenScenario?: () => void } = {},
) {
  return render(
    <MemoryRouter>
      <StudioAiLoraTrainingPanel
        selectedImageSrc={null}
        onInsertImage={onInsertImage}
        clientDeps={fetchImpl ? { fetchImpl, sleep: () => Promise.resolve() } : undefined}
        onShowCharacterConsistency={routes.onShowCharacterConsistency}
        onOpenScenario={routes.onOpenScenario}
      />
    </MemoryRouter>,
  );
}

describe("StudioAiLoraTrainingPanel", () => {
  const originalLanguage = useI18n.getState().lang;
  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: originalLanguage });
  });
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
    globalThis.sessionStorage?.clear();
    globalThis.localStorage?.clear();
    Object.defineProperty(navigator, "locks", { configurable: true, value: {
      request: (_name: string, _options: unknown, callback: (lock: {name: string}) => unknown) => callback({name: "test-lock"}),
    } });
    server.status = null;
  });

  it("키가 없으면 비활성 안내와 키 허브 링크만 보인다", () => {
    renderPanel();
    expect(screen.getByText(/fal\.ai 키가 없어 학습 기능이 꺼져 있어요/)).toBeTruthy();
    const link = screen.getByRole("link", { name: /fal\.ai 키 등록하기/ });
    expect(link.getAttribute("href")).toBe("/settings/api-keys");
    expect(screen.queryByRole("button", { name: /학습 시작/ })).toBeNull();
  });

  it("키가 있으면 학습 폼이 열리고 완료 모델이 없을 때 폴백 안내가 보인다", () => {
    seedKey();
    renderPanel();
    expect(screen.getByRole("button", { name: /학습 시작/ })).toBeTruthy();
    expect(screen.getByText(/아직 학습이 완료된 모델이 없어요/)).toBeTruthy();
    expect(screen.getByText(/본인의 fal 계정에 학습 요금이 청구돼요/)).toBeTruthy();
  });

  it("완료된 잡은 완료 배지와 함께 보이고, 학습 모델로 생성해 캔버스에 넣을 수 있다", async () => {
    seedKey();
    seedCompletedJob();
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const fetchImpl: StudioLoraFetch = async (input) => {
      if (input === "https://cdn.example/gen.png") {
        return new Response(pngBytes, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      if (input.endsWith("/status")) return jsonResponse(200, { status: "COMPLETED" });
      if (input === "https://queue.fal.run/fal-ai/flux-lora") {
        return jsonResponse(200, { request_id: "gen-1", status_url: null, response_url: null });
      }
      return jsonResponse(200, {
        images: [{ url: "https://cdn.example/gen.png", width: 832, height: 1216 }],
        seed: 3,
      });
    };
    const onInsertImage = vi.fn();
    renderPanel(fetchImpl, onInsertImage);

    expect(screen.getByText("주인공 하루")).toBeTruthy();
    expect(screen.getByText("완료")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("만들 장면"), {
      target: { value: "비 오는 골목" },
    });
    fireEvent.click(screen.getByRole("button", { name: /학습 모델로 생성/ }));

    const preview = await screen.findByAltText("학습 모델 생성 결과");
    expect(preview.getAttribute("src")).toBe("https://cdn.example/gen.png");

    fireEvent.click(screen.getByRole("button", { name: "캔버스에 추가" }));
    await waitFor(() => expect(onInsertImage).toHaveBeenCalledTimes(1));
    const [dataUrl, width, height] = onInsertImage.mock.calls[0] as [string, number, number];
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(width).toBe(832);
    expect(height).toBe(1216);
  });

  it("학습 접수 흐름 — 이미지 4장 → 업로드→제출 뒤 잡 카드가 대기 중으로 뜬다(전부 목)", async () => {
    seedKey();
    const calls: string[] = [];
    const fetchImpl: StudioLoraFetch = async (input, init) => {
      calls.push(`${init?.method ?? "GET"} ${input}`);
      if (input.includes("/storage/upload/initiate")) {
        return jsonResponse(200, {
          file_url: "https://cdn.example/set.zip",
          upload_url: "https://cdn.example/upload?sig=1",
        });
      }
      if (init?.method === "PUT") return new Response(null, { status: 200 });
      return jsonResponse(200, {
        request_id: "train-1",
        status_url: "https://queue.fal.run/fal-ai/flux-lora-fast-training/requests/train-1/status",
        response_url: "https://queue.fal.run/fal-ai/flux-lora-fast-training/requests/train-1",
      });
    };
    const pngDataUrl = (seed: number) => {
      const bytes = new Uint8Array([137, 80, 78, 71, seed, 2, 3, 4]);
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return `data:image/png;base64,${btoa(binary)}`;
    };
    const clientDeps = { fetchImpl, sleep: () => Promise.resolve() };
    const view = render(
      <MemoryRouter>
        <StudioAiLoraTrainingPanel
          selectedImageSrc={pngDataUrl(1)}
          onInsertImage={vi.fn()}
          clientDeps={clientDeps}
        />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText(/캐릭터\(또는 화풍\) 이름/), {
      target: { value: "하루" },
    });
    for (const seed of [1, 2, 3, 4]) {
      view.rerender(
        <MemoryRouter>
          <StudioAiLoraTrainingPanel
            selectedImageSrc={pngDataUrl(seed)}
            onInsertImage={vi.fn()}
            clientDeps={clientDeps}
          />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: /선택한 이미지 담기/ }));
    }
    expect(screen.getByText(/학습 이미지 4장/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /학습 시작/ }));
    expect(await screen.findByText("대기 중")).toBeTruthy();
    expect(screen.getByText(/학습을 접수했어요/)).toBeTruthy();
    // 호출 순서: 업로드 개시 → 바이트 PUT → 학습 제출
    expect(calls[0]).toContain("/storage/upload/initiate");
    expect(calls[1]).toContain("PUT");
    expect(calls[2]).toContain("/fal-ai/flux-lora-fast-training");
  });

  it("작가 화풍 학습 모드에서는 그림체 특성 선택·본인 원고 확인 검증·완료 화풍 조회를 지원한다", () => {
    const validCheck = validateStudioStyleTrainingDataset({
      images: [
        "data:image/png;base64,iVBORw0KGgo=",
        "data:image/png;base64,iVBORw0KGg1=",
        "data:image/png;base64,iVBORw0KGg2=",
        "data:image/png;base64,iVBORw0KGg3=",
      ],
      artistOwnershipConfirmed: false,
      kind: "style",
    });
    expect(validCheck.ready).toBe(false);
    expect(validCheck.blockingReason).toContain("창작 그림체 데이터");

    seedKey();
    const styleJob: StudioLoraTrainingJob = {
      ...createStudioLoraJobRecord({
        id: "lora-style-moon",
        characterLabel: "달빛 로맨스 화풍",
        triggerWord: "moonrom",
        kind: "style",
        providerRequestId: "req-style-moon",
        statusUrl: null,
        responseUrl: null,
        trainingImageCount: 8,
        artistOwnershipConfirmed: true,
        styleTraits: {
          lineWeight: "fine",
          shadingMode: "soft-gradient",
          paletteMood: "pastel",
        },
      }),
      status: "completed",
      resultVerifiedAt: "2026-10-06T00:00:00.000Z",
      loraFileUrl: "https://cdn.example/moonrom.safetensors",
    };

    const storage = browserStudioLoraJobStorage();
    saveStudioLoraJobs(storage, [styleJob]);
    const loadedJobs = loadStudioLoraJobs(storage);

    const completedStyles = listCompletedStudioStyleModels(loadedJobs);
    expect(completedStyles).toHaveLength(1);
    expect(findCompletedStudioStyleModel(loadedJobs, "달빛 로맨스 화풍")?.id).toBe("lora-style-moon");
    expect(findCompletedStudioStyleModel(loadedJobs, "moonrom")?.id).toBe("lora-style-moon");

    const prompt = buildStudioLoraGenerationPrompt(styleJob, "벚꽃 아래 마주 선 두 사람");
    expect(prompt).toContain("moonrom");
    expect(prompt).toContain("delicate fine lineart");
    expect(prompt).toContain("pastel");

    seedKey();
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "화풍 학습" }));
    expect(screen.getByLabelText("선화 굵기·터치")).toBeTruthy();
    expect(screen.getByLabelText("채색·명암 방식")).toBeTruthy();
    expect(screen.getByLabelText("색감 무드")).toBeTruthy();
    expect(screen.getByLabelText(/본인 창작 그림체 데이터/)).toBeTruthy();
  });

  it("키와 실제 학습 결과 없이 가짜 완료 모델을 만들지 않는다", () => {
    const onInsertImage = vi.fn();
    renderPanel(undefined, onInsertImage);
    expect(screen.queryByTestId("enable-builtin-style-engine-btn")).toBeNull();
    expect(screen.queryByRole("button", { name: /학습 시작/ })).toBeNull();
    expect(loadStudioLoraJobs(browserStudioLoraJobStorage())).toEqual([]);
    expect(onInsertImage).not.toHaveBeenCalled();
  });

  it("키가 없으면 기본 화풍 엔진 없이 학습 없는 도구 두 곳을 안내하고, 콜백이 없으면 이동 단추를 숨긴다", () => {
    renderPanel();
    expect(screen.queryByTestId("enable-builtin-style-engine-btn")).toBeNull();
    expect(screen.queryByText(/기본 화풍 엔진/)).toBeNull();
    expect(screen.getByText("같은 캐릭터를 다시 그리기")).toBeTruthy();
    expect(screen.getByText("내 그림체로 컷 그리기")).toBeTruthy();
    expect(screen.getByText(/'AI 이미지 참조 팩'에 내 그림을 '화풍' 역할로 넣으면/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /캐릭터 일관성으로 가기/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /AI 코믹 디렉터 열기/ })).toBeNull();
  });

  it("콜백을 넘기면 캐릭터 일관성·AI 코믹 디렉터로 가는 단추가 그 콜백을 부른다", () => {
    const onShowCharacterConsistency = vi.fn();
    const onOpenScenario = vi.fn();
    renderPanel(undefined, vi.fn(), { onShowCharacterConsistency, onOpenScenario });
    fireEvent.click(screen.getByRole("button", { name: /캐릭터 일관성으로 가기/ }));
    expect(onShowCharacterConsistency).toHaveBeenCalledTimes(1);
    expect(onOpenScenario).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /AI 코믹 디렉터 열기/ }));
    expect(onOpenScenario).toHaveBeenCalledTimes(1);
  });

  it("무료 경로나 참조 지원이 꺼져 있으면 쓸 수 없다고 알리고, 켜져 있으면 로그인·서버 전송·하루 장수·참조 장수를 밝힌다", () => {
    const unavailableStatuses: unknown[] = [
      null,
      { ...FREE_READY_STATUS, configured: false },
      { ...FREE_READY_STATUS, references: { ...FREE_READY_STATUS.references, configured: false } },
      { ...FREE_READY_STATUS, references: undefined },
    ];
    for (const status of unavailableStatuses) {
      server.status = status;
      const view = renderPanel();
      expect(screen.getByTestId("studio-lora-keyless-free-unavailable")).toBeTruthy();
      expect(screen.queryByTestId("studio-lora-keyless-free-notice")).toBeNull();
      view.unmount();
    }

    server.status = FREE_READY_STATUS;
    renderPanel();
    const notice = screen.getByTestId("studio-lora-keyless-free-notice").textContent ?? "";
    expect(notice).toContain("로그인이 필요하고");
    expect(notice).toContain("ToonStudio 서버를 거쳐 무료 이미지 AI 제공자로 전송돼요");
    expect(notice).toContain("한국어 장면 설명은 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며");
    expect(notice).toContain("하루 20장");
    expect(notice).toContain("최대 4장");
    expect(screen.queryByTestId("studio-lora-keyless-free-unavailable")).toBeNull();
  });

  // 아래 두 시험은 예전 키 없는 '기본 화풍 엔진' 기록에 대한 병합 뒤 동작을 고정한다. REA 12는 이 기록을 마운트 때
  // 실패로 되쓰고 건수 안내와 지우기 단추를 뒀지만, main은 이전 로컬 프리셋의 출처를 보존해 읽기 전용으로만 보이고
  // 전역 기록은 현재 계정에 노출하지 않는다(0daae924f). 그래서 렌더는 원장을 한 글자도 바꾸지 않고, 키가 있든 없든
  // 이전 프리셋 기록을 세거나 지우는 화면은 없다.
  it("키가 없으면 전역 원장의 예전 기본 화풍 엔진 기록을 보이지도 세지도 않고 지우는 단추도 없으며, 렌더만으로는 원장을 고쳐 쓰지 않는다", () => {
    seedLegacyBuiltinJob();
    const before = localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY);
    expect(before).toContain("lora://builtin-style/x.safetensors");
    const fetchImpl = vi.fn<StudioLoraFetch>();
    renderPanel(fetchImpl);
    expect(screen.getByTestId("studio-lora-keyless-routes")).toBeTruthy();
    // 키가 없으면 기록 목록을 그리지 않는다. 이름·트리거 워드도, '이전 프리셋 기록' 카드나 건수 안내도 없다.
    expect(screen.queryByText(/무협 수묵체/)).toBeNull();
    expect(screen.queryByText(/muhyup/)).toBeNull();
    expect(screen.queryByText(/프리셋 기록/)).toBeNull();
    // 이동 콜백을 넘기지 않은 키 없는 화면에는 단추가 하나도 없고(지우기·정리·생성 단추 없음) 링크는 키 등록 하나뿐이다.
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/settings/api-keys"]);
    // 출처 보존: 실패로 바꾸거나 되쓰지 않고, 다른 원장으로 옮기지도 않으며, 공급자도 부르지 않는다.
    expect(localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY)).toBe(before);
    const ledgerKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "")
      .filter((key) => key.startsWith(STUDIO_LORA_JOBS_STORAGE_KEY));
    expect(ledgerKeys).toEqual([STUDIO_LORA_JOBS_STORAGE_KEY]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("키가 있으면 현재 계정의 이전 프리셋은 진짜 학습 모델 옆에서도 읽기 전용 카드로만 보이고, 고를 수 없으며 지우는 단추가 없다", () => {
    seedKey();
    seedLegacyBuiltinJob(seedCompletedJob());
    const key = studioLoraJobsStorageKey(currentStudioLoraAccountScope());
    const before = localStorage.getItem(key);
    expect(before).toContain("lora://builtin-style/x.safetensors");
    const fetchImpl = vi.fn<StudioLoraFetch>();
    renderPanel(fetchImpl);
    const legacyCard = screen.getByText("무협 수묵체").closest("li");
    if (!legacyCard) throw new Error("이전 프리셋 카드를 찾지 못했어요.");
    expect(within(legacyCard).getByText("이전 프리셋 기록")).toBeTruthy();
    expect(within(legacyCard).getByText(/실제 학습 모델이 아닌 이전 로컬 프리셋/)).toBeTruthy();
    // 읽기 전용: 이전 프리셋 카드에는 단추도 링크도 없다(새로고침·취소·생성·지우기 모두 없음).
    expect(within(legacyCard).queryAllByRole("button")).toEqual([]);
    expect(within(legacyCard).queryAllByRole("link")).toEqual([]);
    // 이전 프리셋은 생성 대상이 아니다. 고를 수 있는 모델은 진짜 학습 기록 하나뿐이다.
    const options = within(screen.getByLabelText("사용할 학습 모델")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["주인공 하루 (haru)"]);
    // 기록을 지우는 단추는 진짜 학습 기록의 것 하나뿐이고, 이전 프리셋 기록을 세는 안내는 없다.
    const removeButtons = screen.getAllByRole("button", { name: /기록 지우기/ });
    expect(removeButtons.map((button) => button.getAttribute("aria-label"))).toEqual(["주인공 하루 학습 기록 지우기"]);
    expect(screen.queryByText(/프리셋 기록 \d+건/)).toBeNull();
    // 렌더는 현재 계정 원장을 바꾸지 않고, 전역 원장을 만들지도 않으며, 공급자도 부르지 않는다.
    expect(localStorage.getItem(key)).toBe(before);
    expect(localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("키가 없으면 프리셋 안내만 표시하고 이전 완료 기록으로 생성하지 않는다", () => {
    seedCompletedJob();
    const fetchImpl = vi.fn<StudioLoraFetch>();
    const onInsertImage = vi.fn();
    const before = localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY);
    renderPanel(fetchImpl, onInsertImage);
    expect(screen.getByText(/프리셋은 모델 학습을 수행하지 않아요/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /학습 시작|학습 모델로 생성/ })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(onInsertImage).not.toHaveBeenCalled();
    expect(localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY)).toBe(before);
  });

  it("현재 계정의 이전 프리셋은 읽기 전용으로 구분하고 언어 변경을 반영한다", () => {
    seedKey();
    const legacy: StudioLoraTrainingJob = {
      ...seedCompletedJob(),
      id: "legacy-virtual", kind: "style", providerRequestId: "request-old",
      loraFileUrl: "lora://builtin-style/toonchar.safetensors",
    };
    saveStudioLoraJobs(browserStudioLoraJobStorage(), [legacy]);
    const key = studioLoraJobsStorageKey(currentStudioLoraAccountScope());
    const before = localStorage.getItem(key);
    const fetchImpl = vi.fn<StudioLoraFetch>();
    renderPanel(fetchImpl);
    expect(screen.getByText("이전 프리셋 기록")).toBeTruthy();
    expect(screen.getByText(/실제 학습 모델이 아닌 이전 로컬 프리셋/)).toBeTruthy();
    expect(screen.queryByText("완료", { exact: true })).toBeNull();
    expect(screen.queryByRole("link", { name: "LoRA 파일 열기" })).toBeNull();
    expect(screen.queryByRole("button", { name: /이 모델로 생성|상태 새로고침|학습 취소 요청|기존 요청 확인/ })).toBeNull();
    expect(screen.queryByLabelText("사용할 학습 모델")).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(loadStudioLoraJobs(browserStudioLoraJobStorage())[0]).toMatchObject({ loraFileUrl: null, legacyLocalPreset: true });
    expect(localStorage.getItem(key)).toBe(before);
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByText("Previous preset record")).toBeTruthy();
    expect(screen.getByText("This is a previous local preset, not a trained model.")).toBeTruthy();
    expect(screen.queryByText("이전 프리셋 기록")).toBeNull();
  });

  it("소유 계정을 확인하지 못한 전역 기록은 보존하되 현재 계정에 상세를 노출하거나 가져오지 않는다", () => {
    seedKey();
    const unknownOwner: StudioLoraTrainingJob = {
      ...createStudioLoraJobRecord({
        id: "legacy-unknown-owner", characterLabel: "소유 미확인 인물",
        triggerWord: "PRIVATE_PRESET", kind: "style", providerRequestId: "local-private",
        statusUrl: null, responseUrl: null, trainingImageCount: 7, nowIso: "2026-10-06T00:00:00.000Z",
      }),
      status: "completed", loraFileUrl: "lora://builtin-style/private.safetensors",
    };
    saveStudioLoraJobs(browserStudioLoraJobStorage(), [unknownOwner], null);
    const before = localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY);
    const fetchImpl = vi.fn<StudioLoraFetch>();
    renderPanel(fetchImpl);
    expect(screen.queryByText(unknownOwner.characterLabel)).toBeNull();
    expect(screen.queryByText(unknownOwner.triggerWord)).toBeNull();
    expect(screen.queryByText("이전 프리셋 기록")).toBeNull();
    expect(loadStudioLoraJobs(browserStudioLoraJobStorage())).toEqual([]);
    expect(localStorage.getItem(studioLoraJobsStorageKey(currentStudioLoraAccountScope()))).toBeNull();
    expect(localStorage.getItem(STUDIO_LORA_JOBS_STORAGE_KEY)).toBe(before);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

});
