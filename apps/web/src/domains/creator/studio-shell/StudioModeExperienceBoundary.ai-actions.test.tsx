// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  isStudioFreeLayerEditOpenDetail,
  STUDIO_FREE_LAYER_EDIT_OPEN_EVENT,
  takeStudioFreeLayerEditRequest,
  type StudioFreeLayerEditOpenOutcome,
} from "../ai/studio-free-image-layer-edit-request";
import {
  isStudioShadingAssistOpenDetail,
  STUDIO_SHADING_ASSIST_OPEN_EVENT,
  takeStudioShadingAssistRequest,
  type StudioShadingAssistOpenOutcome,
} from "../shading/studio-shading-assist-open-request";
import { createStudioProjectDocument } from "../project/project-document-store";
import { createStudioProject } from "../project/project-library-store";
import type { StudioProjectKind } from "../project/project-definition";

import { StudioModeExperienceBoundary } from "./StudioModeExperienceBoundary";

const requests: string[] = [];
let outcome: StudioFreeLayerEditOpenOutcome = "opened";
const listener = (event: Event) => {
  const detail = event instanceof CustomEvent ? event.detail : null;
  if (!isStudioFreeLayerEditOpenDetail(detail)) return;
  requests.push(detail.mode);
  if (outcome === "unhandled") return;
  detail.outcome = outcome;
  if (outcome === "unsupported") detail.reason = "팀 문서에서 함께 쓰는 소재 원본은 픽셀을 직접 고칠 수 없어요.";
};

const shadingRequests: Array<string | null> = [];
let shadingOutcome: StudioShadingAssistOpenOutcome = "opened";
const shadingListener = (event: Event) => {
  const detail = event instanceof CustomEvent ? event.detail : null;
  if (!isStudioShadingAssistOpenDetail(detail)) return;
  shadingRequests.push(detail.geometry);
  if (shadingOutcome === "unhandled") return;
  detail.outcome = shadingOutcome;
  if (shadingOutcome === "unsupported") detail.reason = "숨긴 레이어예요. 보이게 한 뒤 다시 눌러 주세요.";
};

function renderMode(kind: Extract<StudioProjectKind, "image" | "illustration" | "three-d">) {
  const project = createStudioProject(window.localStorage, { title: kind === "image" ? "사진 보정" : "일러스트", kind });
  const document = createStudioProjectDocument(window.localStorage, project.id, { title: "첫 문서", kind });
  const workspace = kind === "image" ? "image" : kind === "three-d" ? "3d" : "draw";
  render(
    <MemoryRouter>
      <StudioModeExperienceBoundary projectId={project.id} documentId={document.id} workspace={workspace} locale="ko">
        <div />
      </StudioModeExperienceBoundary>
    </MemoryRouter>,
  );
}

function clickAction(label: string): string | null {
  const button = screen.getByText(label).closest("button");
  if (!button) throw new Error(`${label} 버튼이 없어요.`);
  fireEvent.click(button);
  return screen.getByRole("status").textContent;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  requests.length = 0;
  outcome = "opened";
  window.addEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, listener);
  shadingRequests.length = 0;
  shadingOutcome = "opened";
  window.addEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, shadingListener);
});

afterEach(() => {
  window.removeEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, listener);
  takeStudioFreeLayerEditRequest();
  window.removeEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, shadingListener);
  takeStudioShadingAssistRequest();
  window.localStorage.clear();
  cleanup();
});

function WorkspaceLocation() {
  const { pathname, search, hash, state } = useLocation();
  return <output data-testid="mode-route" data-state={JSON.stringify(state)}>{pathname}{search}{hash}</output>;
}

it("같은 문서에서 검토로 바꾸면 컷·언어·버전·방과 원래 위치를 유지하고 3D 전용 옵션만 걷어 낸다", () => {
  const project = createStudioProject(window.localStorage, { title: "항구", kind: "three-d" });
  const doc = createStudioProjectDocument(window.localStorage, project.id, { title: "부두", kind: "three-d" });
  const pathname = `/studio/p/${project.id}/d/${doc.id}`;
  const entry = {
    pathname,
    search: "?workspace=3d&tool3d=dcc&dcc=scene&focus=cut%3A2&room=desk&language=ko&version=v3",
    hash: "#page-2",
    state: { from: "manuscript" },
  };
  render(
    <MemoryRouter initialEntries={[entry]}>
      <WorkspaceLocation />
      <StudioModeExperienceBoundary projectId={project.id} documentId={doc.id} workspace="3d" locale="ko">
        <div />
      </StudioModeExperienceBoundary>
    </MemoryRouter>,
  );
  const trigger = document.querySelector('[data-studio-mode-experience] summary');
  if (!trigger) throw new Error("제작 모드 메뉴가 없어요.");
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "검토", pressed: false }));
  const route = screen.getByTestId("mode-route");
  expect(route.textContent).toBe(`${pathname}?workspace=review&focus=cut%3A2&room=desk&language=ko&version=v3#page-2`);
  expect(route.getAttribute("data-state")).toBe(JSON.stringify(entry.state));
});

describe("모드 패널 AI 액션 → 그림 레이어 AI 편집", () => {
  it("이미지 모드의 지우기·채우기·넓히기·클린업은 각 모드로 열기를 요청하고 열었다고 알린다", () => {
    renderMode("image");
    expect(clickAction("오브젝트 제거")).toBe("선택한 그림 레이어의 AI 지우기·채우기·넓히기를 열었어요.");
    clickAction("생성형 채우기");
    clickAction("이미지 확장");
    clickAction("클린업");
    expect(requests).toEqual(["remove", "fill", "expand", "remove"]);
  });

  it("일러스트 모드의 선택 영역 수정은 채우기로 열기를 요청한다", () => {
    renderMode("illustration");
    clickAction("선택 영역 수정");
    expect(requests).toEqual(["fill"]);
  });

  it("결과마다 알림이 다르다", () => {
    renderMode("image");
    outcome = "no-image";
    expect(clickAction("오브젝트 제거")).toBe("캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요.");
    outcome = "unsupported";
    expect(clickAction("이미지 확장")).toBe("이 그림은 AI로 고칠 수 없어요: 팀 문서에서 함께 쓰는 소재 원본은 픽셀을 직접 고칠 수 없어요.");
    outcome = "unhandled";
    expect(clickAction("생성형 채우기")).toBe("작업 패널(속성)을 열고 그림 레이어를 골라 주세요.");
  });

  it("다른 AI 액션은 지금처럼 AI 도구 탭 경로를 쓴다", () => {
    renderMode("illustration");
    expect(clickAction("러프 → 선화")).toBe("AI 메뉴에서 해당 작업을 이어서 선택하세요.");
    expect(requests).toEqual([]);
  });
});

describe("모드 패널 조명 액션 → 자동 명암 AI 입체(REA 9회차)", () => {
  it("3D 모드의 조명 프리셋은 팔레트 탭 대신 자동 명암을 AI 입체로 열기를 요청하고 결과별로 알린다", () => {
    renderMode("three-d");
    expect(clickAction("조명 프리셋")).toBe("자동 명암을 AI 입체로 열었어요.");
    shadingOutcome = "no-image";
    expect(clickAction("조명 프리셋")).toBe("캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요.");
    shadingOutcome = "unsupported";
    expect(clickAction("조명 프리셋")).toBe("이 그림에는 쓸 수 없어요: 숨긴 레이어예요. 보이게 한 뒤 다시 눌러 주세요.");
    shadingOutcome = "unhandled";
    expect(clickAction("조명 프리셋")).toBe("작업 패널(속성)을 열고 그림 레이어를 골라 주세요.");
    expect(shadingRequests).toEqual(["depth", "depth", "depth", "depth"]);
    expect(requests).toEqual([]);
  });

  it("다른 3D 액션은 예전 경로를 쓰고 열기 요청을 보내지 않는다", () => {
    renderMode("three-d");
    expect(clickAction("구도 제안")).toBe("AI 메뉴에서 해당 작업을 이어서 선택하세요.");
    expect(shadingRequests).toEqual([]);
  });
});
