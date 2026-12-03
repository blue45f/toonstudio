// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  isStudioFreeLayerEditOpenDetail,
  STUDIO_FREE_LAYER_EDIT_OPEN_EVENT,
  takeStudioFreeLayerEditRequest,
} from "./studio-free-image-layer-edit-request";
import {
  isStudioShadingAssistOpenDetail,
  STUDIO_SHADING_ASSIST_OPEN_EVENT,
  takeStudioShadingAssistRequest,
} from "../shading/studio-shading-assist-open-request";
import {
  createStudioAiGenerationQueueStore,
  resetStudioAiGenerationQueueStoresForTest,
} from "./studio-ai-generation-queue-store";
import {
  isStudioImageFillToolOpenDetail,
  STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT,
  takeStudioImageFillToolRequest,
} from "./studio-image-fill-tools-open-request";
import { StudioAiGenerationQueueGateway } from "./StudioAiGenerationQueueGateway";
import { StudioAiGenerationQueuePanel } from "./StudioAiGenerationQueuePanel";

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe("StudioAiGenerationQueuePanel (AI 작업 바로가기)", () => {
  afterEach(() => {
    cleanup();
    resetStudioAiGenerationQueueStoresForTest();
  });

  it("작성 폼·거짓 전송·크레딧 문구·추천 시작 단추 없이 일곱 줄 바로가기만 보인다", async () => {
    useI18n.setState({ lang: "ko" });
    const store = createStudioAiGenerationQueueStore({ documentId: "doc-shortcuts", storage: createMemoryStorage() });
    const { container } = render(<StudioAiGenerationQueuePanel documentId="doc-shortcuts" store={store} onOpenAssistTool={vi.fn()} />);
    await waitFor(() => expect(store.getSnapshot().hydrated).toBe(true));
    expect(container.querySelectorAll("[data-studio-ai-queue-route]")).toHaveLength(7);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    const text = container.textContent ?? "";
    for (const removed of ["생성 요청", "외부 전송", "크레딧", "추천 선화 정리", "비파괴 초안"]) expect(text, removed).not.toContain(removed);
    for (const name of ["선화 정리 열기", "자동 채색 힌트 열기", "캐릭터 일관성 열기", "컷 구성 열기", "대사 제안 열기", "AI 지우기·채우기·넓히기 열기", "자동 명암 열기"]) {
      expect(screen.getByRole("button", { name }), name).toBeTruthy();
    }
    // 기록이 없으면 지난 기록 영역을 그리지 않는다.
    expect(container.querySelector('[data-studio-ai-queue-history="true"]')).toBeNull();
  });

  it("선화 정리·자동 채색 힌트 단추는 채우기·선화 탭 열기를 요청하고 결과를 알린다", () => {
    useI18n.setState({ lang: "ko" });
    const tools: string[] = [];
    const listener = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioImageFillToolOpenDetail(detail)) return;
      tools.push(detail.tool);
      if (detail.tool === "line-cleanup") {
        detail.outcome = "opened";
      } else {
        detail.outcome = "unsupported";
        detail.reason = "그림 데이터를 아직 읽을 수 없어요. 잠시 뒤 다시 눌러 주세요.";
      }
    };
    window.addEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listener);
    try {
      const onAnnounce = vi.fn();
      const store = createStudioAiGenerationQueueStore({ documentId: "doc-fill", storage: createMemoryStorage() });
      render(<StudioAiGenerationQueuePanel documentId="doc-fill" store={store} onAnnounce={onAnnounce} />);
      fireEvent.click(screen.getByRole("button", { name: "선화 정리 열기" }));
      expect(onAnnounce).toHaveBeenLastCalledWith("선택한 그림 레이어의 선화 정리를 열었어요.");
      fireEvent.click(screen.getByRole("button", { name: "자동 채색 힌트 열기" }));
      expect(onAnnounce).toHaveBeenLastCalledWith("이 그림에서는 쓸 수 없어요: 그림 데이터를 아직 읽을 수 없어요. 잠시 뒤 다시 눌러 주세요.");
      expect(tools).toEqual(["line-cleanup", "auto-color"]);
    } finally {
      window.removeEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listener);
      takeStudioImageFillToolRequest("line-cleanup");
      takeStudioImageFillToolRequest("auto-color");
    }
  });

  it("팝오버 도구 콜백이 없으면 그 세 단추를 숨기고, 있으면 옳은 도구로 부르고 알린다", () => {
    useI18n.setState({ lang: "ko" });
    const store = createStudioAiGenerationQueueStore({ documentId: "doc-assist", storage: createMemoryStorage() });
    const { unmount } = render(<StudioAiGenerationQueuePanel documentId="doc-assist" store={store} />);
    for (const name of ["캐릭터 일관성 열기", "컷 구성 열기", "대사 제안 열기"]) expect(screen.queryByRole("button", { name }), name).toBeNull();
    expect(screen.getByText("캐릭터 일관성")).toBeTruthy();
    unmount();

    const onOpenAssistTool = vi.fn();
    const onAnnounce = vi.fn();
    render(<StudioAiGenerationQueuePanel documentId="doc-assist" store={store} onOpenAssistTool={onOpenAssistTool} onAnnounce={onAnnounce} />);
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 일관성 열기" }));
    fireEvent.click(screen.getByRole("button", { name: "컷 구성 열기" }));
    fireEvent.click(screen.getByRole("button", { name: "대사 제안 열기" }));
    expect(onOpenAssistTool.mock.calls.map(([tool]) => tool)).toEqual(["character", "composition", "dialogue"]);
    expect(onAnnounce).toHaveBeenLastCalledWith("같은 화면 위쪽에 대사 제안 도구를 열었어요.");
  });

  it("예전 기록은 지난 기록으로 보이고, 불러올 때 취소된 작업은 옮긴 곳을 알리며 승인·적용 단추가 없다", async () => {
    useI18n.setState({ lang: "ko" });
    const storage = createMemoryStorage();
    const old = createStudioAiGenerationQueueStore({ documentId: "doc-history", storage });
    await old.hydrate();
    old.submitForConfirmation({ id: "old-line", skill: "line-cleanup", prompt: "예전 선화 정리 요청", privacy: "cloud-provider" });
    old.submitForConfirmation({ id: "old-outline", skill: "story-outline", prompt: "예전 개요 요청", privacy: "local" });

    const store = createStudioAiGenerationQueueStore({ documentId: "doc-history", storage });
    const onAnnounce = vi.fn();
    render(<StudioAiGenerationQueuePanel documentId="doc-history" store={store} onAnnounce={onAnnounce} />);
    expect(await screen.findByText("지난 기록")).toBeTruthy();
    expect(screen.getByText("예전 선화 정리 요청")).toBeTruthy();
    expect(screen.getAllByText("취소됨")).toHaveLength(2);
    expect(screen.getByText("선화 정리·밑색 채색은 그림 레이어의 '채우기·선화' 탭으로 옮겼어요. 이 작업은 초안을 만들지 않아요.")).toBeTruthy();
    expect(screen.getByText("이 작업은 실제 생성 경로가 없어 초안을 만들지 않아요.")).toBeTruthy();
    for (const name of ["결과 승인", "비파괴 초안 레이어 삽입", "다시 생성", "확인 후 시작"]) expect(screen.queryByRole("button", { name }), name).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "완료 정리" }));
    expect(onAnnounce).toHaveBeenLastCalledWith("완료·취소된 기록을 정리했어요.");
    await waitFor(() => expect(screen.queryByText("지난 기록")).toBeNull());
  });

  it("영역 채우기·캔버스 확장 바로가기는 그림 레이어 대화 상자를 채우기로 연다", () => {
    useI18n.setState({ lang: "ko" });
    const modes: string[] = [];
    const listener = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioFreeLayerEditOpenDetail(detail)) return;
      modes.push(detail.mode);
      detail.outcome = "opened";
    };
    window.addEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, listener);
    try {
      const onAnnounce = vi.fn();
      const store = createStudioAiGenerationQueueStore({ documentId: "doc-moved", storage: createMemoryStorage() });
      render(<StudioAiGenerationQueuePanel documentId="doc-moved" store={store} onAnnounce={onAnnounce} />);
      expect(screen.getByText(/영역 채우기·캔버스 확장은 그림 레이어에서 실제 결과로 해요\./u)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "AI 지우기·채우기·넓히기 열기" }));
      expect(modes).toEqual(["fill"]);
      expect(onAnnounce).toHaveBeenCalledWith("선택한 그림 레이어의 AI 지우기·채우기·넓히기를 열었어요.");
    } finally {
      window.removeEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, listener);
      takeStudioFreeLayerEditRequest();
    }
  });

  it("조명 보정 바로가기의 자동 명암 버튼은 AI 입체 열기를 요청한다", () => {
    useI18n.setState({ lang: "ko" });
    const geometries: Array<string | null> = [];
    const listener = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioShadingAssistOpenDetail(detail)) return;
      geometries.push(detail.geometry);
      detail.outcome = "no-image";
    };
    window.addEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, listener);
    try {
      const onAnnounce = vi.fn();
      const store = createStudioAiGenerationQueueStore({ documentId: "doc-relight", storage: createMemoryStorage() });
      render(<StudioAiGenerationQueuePanel documentId="doc-relight" store={store} onAnnounce={onAnnounce} />);
      expect(screen.getByText(/조명 보정은 그림 레이어의 '자동 명암'\(AI 입체\)에서 실제 결과로 해요\./u)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "자동 명암 열기" }));
      expect(geometries).toEqual(["depth"]);
      expect(onAnnounce).toHaveBeenCalledWith("캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요.");
    } finally {
      window.removeEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, listener);
      takeStudioShadingAssistRequest();
    }
  });

  it("lazy-loads StudioAiGenerationQueuePanel through StudioAiGenerationQueueGateway on click", async () => {
    useI18n.setState({ lang: "ko" });
    render(<StudioAiGenerationQueueGateway documentId="doc-gateway" />);
    expect(screen.queryByTestId("studio-ai-generation-queue-panel")).toBeNull();
    expect(screen.getByText("실제 도구")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /AI 작업 바로가기/ }));
    expect(await screen.findByTestId("studio-ai-generation-queue-panel")).toBeTruthy();
  });
});
