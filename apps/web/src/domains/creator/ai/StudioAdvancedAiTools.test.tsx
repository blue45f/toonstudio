// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import {
  DEFAULT_UNIFIED_AI_AUX_SETTINGS,
  getUnifiedAiAuxSettings,
  lockUnifiedAiAuxSecrets,
  saveUnifiedAiAuxSettings,
} from "@/shared/ai/unified-ai-settings";

import {
  clearStudioAi3dSeedRequestsForTests,
  publishStudioAi3dSeedRequest,
} from "./studio-ai-3d-seed-handoff";
import { StudioAdvancedAiTools } from "./StudioAdvancedAiTools";

afterEach(() => { cleanup(); clearStudioAi3dSeedRequestsForTests(); lockUnifiedAiAuxSecrets(); vi.unstubAllGlobals(); });

function renderTools(userId?: string, onInsert?: React.ComponentProps<typeof StudioAdvancedAiTools>["onInsertGenerated3d"]) {
  const view = render(
    <MemoryRouter>
      <StudioAdvancedAiTools userId={userId} onInsertGenerated3d={onInsert} />
    </MemoryRouter>,
  );
  const details = view.container.querySelector<HTMLDetailsElement>(
    '[data-studio-advanced-ai-tools="true"]',
  );
  expect(details).not.toBeNull();
  expect(view.queryByRole("tabpanel")).toBeNull();
  details!.open = true;
  fireEvent(details!, new Event("toggle"));
  return view;
}

describe("StudioAdvancedAiTools", () => {
  it("starts with the non-destructive local stroke proposal workflow", () => {
    renderTools();

    expect(screen.getByRole("tab", { name: /획 제안/u }).getAttribute("aria-selected"))
      .toBe("true");
    expect(screen.getByRole("tabpanel", { name: /획 제안/u }).textContent)
      .toMatch(/원본 획은 자동으로 수정하지 않아요/u);
  });


  it("mounts advanced runtimes only after the disclosure opens", () => {
    const view = render(
      <MemoryRouter>
        <StudioAdvancedAiTools />
      </MemoryRouter>,
    );

    expect(view.queryByRole("tabpanel")).toBeNull();
    expect(view.container.querySelector('[data-studio-advanced-ai-tools="true"]')?.getAttribute("open"))
      .toBeNull();
  });

  it("supports keyboard tab navigation with instance-safe ids", () => {
    renderTools();
    const stroke = screen.getByRole("tab", { name: /획 제안/u });
    const threeD = screen.getByRole("tab", { name: /AI 3D/u });

    expect(stroke.id).not.toBe(threeD.id);

    const home = new KeyboardEvent("keydown", {
      key: "Home",
      bubbles: true,
      cancelable: true,
    });
    fireEvent(stroke, home);
    expect(home.defaultPrevented).toBe(true);
    expect(stroke.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(stroke, { key: "End" });
    expect(threeD.getAttribute("aria-selected")).toBe("true");
    expect(threeD.getAttribute("tabindex")).toBe("0");

    fireEvent.keyDown(threeD, { key: "ArrowRight" });
    expect(stroke.getAttribute("aria-selected")).toBe("true");
    expect(stroke.getAttribute("tabindex")).toBe("0");
  });

  it("explains login and personal-key requirements for in-app API generation", () => {
    renderTools();

    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));

    expect(screen.getByRole("tabpanel", { name: /AI 3D/u }).textContent)
      .toMatch(/개인 키|자동 전환하지 않습니다/u);
    expect(screen.getByRole("button", { name: "로그인하고 계속" })).not.toBeNull();
  });

  it("개인 API 키 없이 Agent 생성과 기존 GLB 가져오기를 새 탭으로 안내한다", () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    renderTools("agent-credit-user");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    for (const [name, href] of [["VARCO 3D 열기", "https://3d.varco.ai/"], ["Tripo Studio 열기", "https://studio.tripo3d.ai/"], ["Meshy Agent 열기", "https://www.meshy.ai/discover"], ["GLB 가져오기", "/studio/bg3d"], ["Blender 연동", "/studio/engines"]]) {
      const link = screen.getByRole("link", { name });
      expect(link.getAttribute("href")).toBe(href);
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
    expect(screen.getByText(/크레딧 사용은 해당 사이트에서 진행해요/u)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "3D 생성 시작" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("키나 로그인 없이 외부 모델을 고르고 다른 파일로 바꿀 때 이전 모델이 남지 않는다", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const insert = vi.fn();
    renderTools(undefined, insert);
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    const field = screen.getByLabelText("이 기기의 GLB 파일");
    const header = new Uint32Array([0x46546c67, 2, 24, 4, 0x4e4f534a, 0x20207d7b]);
    const file = new File([header], "model.glb", { type: "model/gltf-binary" });
    fireEvent.change(field, { target: { files: [file] } });
    const add = await screen.findByRole("button", { name: "이 컷의 무대에 놓기" });
    fireEvent.click(screen.getByRole("button", { name: "인물" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "전체 높이 (cm)" }), { target: { value: "166" } });
    fireEvent.click(add);
    expect(insert).toHaveBeenCalledExactlyOnceWith({ file, placement: { classification: "character", heightMeters: 1.66 } });
    const arms = screen.getByRole("checkbox", { name: /T자 자세/ });
    expect(arms).toHaveProperty("checked", true);
    fireEvent.click(arms);
    fireEvent.click(screen.getByRole("button", { name: "높이 1cm 늘리기" }));
    fireEvent.click(add);
    expect(insert).toHaveBeenLastCalledWith({ file, placement: { classification: "character", heightMeters: 1.67, keepRigPose: true } });
    fireEvent.click(screen.getByRole("button", { name: "높이 1cm 줄이기" }));
    expect(screen.getByRole("spinbutton", { name: "전체 높이 (cm)" })).toHaveProperty("value", "166");
    fireEvent.click(screen.getByRole("button", { name: "선택한 GLB 빼기" }));
    expect(screen.queryByRole("button", { name: "이 컷의 무대에 놓기" })).toBeNull();
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { files: [file] } });
    await screen.findByRole("button", { name: "이 컷의 무대에 놓기" });
    fireEvent.change(field, { target: { files: [new File([new Uint8Array(40)], "mismatch.glb")] } });
    await screen.findByText(/GLB 파일을 읽지 못했어요/u);
    expect(screen.queryByRole("button", { name: "이 컷의 무대에 놓기" })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("외부 소품의 실제 치수와 역할별 높이를 유지하고 방향을 고른 뒤 한 번만 넘긴다", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const insert = vi.fn();
    renderTools(undefined, insert);
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    const field = screen.getByLabelText("이 기기의 GLB 파일");
    const content = new TextEncoder().encode(JSON.stringify({
      asset: { version: "2.0" }, nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ type: "VEC3", count: 3, componentType: 5126, min: [0, 0, 0], max: [0.2, 0.119, 0.04] }],
    }));
    const padded = new Uint8Array(Math.ceil(content.length / 4) * 4).fill(32);
    padded.set(content);
    const header = new Uint32Array([0x46546c67, 2, 20 + padded.length, padded.length, 0x4e4f534a]);
    const file = new File([header, padded], "카메라.glb", { type: "model/gltf-binary" });
    const slice = vi.spyOn(file, "slice");
    const load = () => fireEvent.change(field, { target: { files: [file] } });
    const button = (name: string) => screen.getByRole("button", { name });
    const click = (name: string) => fireEvent.click(button(name));
    const place = "이 컷의 무대에 놓기";
    load();
    await screen.findByRole("button", { name: place });
    expect(slice.mock.calls).toEqual([[0, 20], [20, file.size]]);
    const height = screen.getByRole("spinbutton", { name: "전체 높이 (cm)" });
    expect(height).toHaveProperty("value", "11.9");
    expect(screen.getByText("예상 폭 20 · 깊이 4 cm")).toBeTruthy();
    const clockwise = "오른쪽으로 90° 돌리기";
    for (const degrees of [90, 180, -90, 0]) {
      click(clockwise);
      expect(screen.getByText(`배치 방향 ${degrees}°`)).toBeTruthy();
    }
    click("왼쪽으로 90° 돌리기");
    expect(screen.getByText("예상 폭 4 · 깊이 20 cm")).toBeTruthy();
    click("원래 방향으로 되돌리기");
    click(clockwise);
    click("높이 1cm 늘리기");
    expect(height).toHaveProperty("value", "12.9");
    click("인물");
    expect(height).toHaveProperty("value", "170");
    fireEvent.change(height, { target: { value: "164.5" } });
    click("소품");
    expect(height).toHaveProperty("value", "12.9");
    click("파일 높이 11.9 cm");
    expect(height).toHaveProperty("value", "11.9");
    for (const value of ["0.9", "1.01", "1200.1"]) {
      fireEvent.change(height, { target: { value } });
      expect(button(place)).toHaveProperty("disabled", true);
    }
    fireEvent.change(height, { target: { value: "1" } });
    expect(button("높이 1cm 줄이기")).toHaveProperty("disabled", true);
    click(place);
    expect(insert).toHaveBeenCalledExactlyOnceWith({
      file, placement: { classification: "prop", heightMeters: 0.01, yawOffsetDegrees: 90 },
    });
    click("인물");
    expect(height).toHaveProperty("value", "164.5");
    load();
    await screen.findByRole("button", { name: place });
    expect(screen.getByRole("spinbutton", { name: "전체 높이 (cm)" })).toHaveProperty("value", "11.9");
    expect(screen.getByText("배치 방향 0°")).toBeTruthy();
    expect(network).not.toHaveBeenCalled();
  });

  it("키가 없는 계정은 요청할 때만 완성 모델 내역을 읽고 생성 폼을 열지 않는다", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json([]));
    vi.stubGlobal("fetch", fetchMock);
    renderTools("returning-artist");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "내가 완성한 3D 모델 불러오기" }));
    await screen.findByText("다시 사용할 수 있는 모델이 없어요.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url).endsWith("/jobs")).toBe(true);
    expect(new Headers(init?.headers).has("X-Studio-3D-Provider-Key")).toBe(false);
    expect(screen.queryByRole("button", { name: "3D 생성 시작" })).toBeNull();
  });

  it("같은 패널에서 계정이 바뀌면 앞 계정이 열어둔 내역을 닫고 다음 요청을 기다린다", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json([]));
    vi.stubGlobal("fetch", fetchMock);
    const view = renderTools("first-artist");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    fireEvent.click(screen.getByRole("button", { name: "내가 완성한 3D 모델 불러오기" }));
    await screen.findByText("다시 사용할 수 있는 모델이 없어요.");
    view.rerender(<MemoryRouter><StudioAdvancedAiTools userId="second-artist" /></MemoryRouter>);
    expect(screen.queryByText("다시 사용할 수 있는 모델이 없어요.")).toBeNull();
    expect(screen.getByRole("button", { name: "내가 완성한 3D 모델 불러오기" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "3D 생성 시작" })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("개인 키가 있어도 로그인 전에는 생성과 작업 기록을 요청하지 않는다", () => {
    saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS, varcoApiKey: "model-fixture-only" });
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    renderTools();
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    expect(screen.queryByRole("button", { name: "3D 생성 시작" })).toBeNull();
    expect(screen.queryByRole("button", { name: "내가 완성한 3D 모델 불러오기" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Meshy 키만 있어도 3D 생성 화면과 연결된 공급자를 표시한다", () => {
    saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS, meshyApiKey: "fixture-meshy-key" });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json([])));
    renderTools("meshy-user");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    expect(screen.getByRole("button", { name: "3D 생성 시작" })).not.toBeNull();
    expect(screen.getByRole<HTMLOptionElement>("option", { name: "Meshy" }).selected).toBe(true);
    expect(screen.queryByRole("option", { name: "Hyper3D / Rodin" })).toBeNull();
    expect(screen.getByRole("tabpanel", { name: /AI 3D/u }).textContent).toContain("Tripo Studio 구독 크레딧은 별도");
  });

  it("작업 화면에서 3D 키를 적용하고 다른 키에 영향 없이 해제한다", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json([]));
    vi.stubGlobal("fetch", fetchMock);
    renderTools("drawing");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    fireEvent.click(screen.getByRole("button", { name: "3D 생성용 키 연결" }));
    const field = screen.getByLabelText("API 키");
    expect(field.getAttribute("type")).toBe("password");
    fireEvent.change(field, { target: { value: "model-fixture-only" } });
    fireEvent.click(screen.getByRole("button", { name: "현재 화면에 적용" }));
    expect(getUnifiedAiAuxSettings().varcoApiKey).toBe("model-fixture-only");
    expect(screen.getByTestId("studio-ai-3d-provider-select")).toHaveProperty("value", "varco-3d");
    expect(JSON.stringify(sessionStorage)).not.toContain("model-fixture-only");
    expect(JSON.stringify(localStorage)).not.toContain("model-fixture-only");
    fireEvent.click(screen.getByRole("button", { name: /3D 키 관리/u }));
    expect(screen.getByLabelText("새 API 키로 바꾸기")).toHaveProperty("value", "");
    fireEvent.change(screen.getByLabelText("키 발급 서비스"), { target: { value: "meshyApiKey" } });
    const other = screen.getByLabelText("API 키");
    fireEvent.change(other, { target: { value: "second-fixture" } });
    fireEvent.keyDown(other, { key: "Enter" });
    expect(getUnifiedAiAuxSettings().meshyApiKey).toBe("second-fixture");
    fireEvent.click(screen.getByRole("button", { name: /3D 키 관리/u }));
    fireEvent.click(screen.getByRole("button", { name: "이 키 지우기" }));
    expect(getUnifiedAiAuxSettings().meshyApiKey).toBe("");
    expect(getUnifiedAiAuxSettings().varcoApiKey).toBe("model-fixture-only");
    await screen.findByText("VARCO 3D", { selector: "option" });
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });

  it("여러 개인 키가 연결되면 각 공급자를 선택할 수 있다", () => {
    saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS,
      tripoApiKey: "fixture-tripo-key", meshyApiKey: "fixture-meshy-key", varcoApiKey: "fixture-varco-key" });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json([])));
    renderTools("many-provider-user");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    for (const name of ["Meshy", "Tripo Developer", "VARCO 3D"]) expect(screen.getByRole("option", { name })).not.toBeNull();
  });

  it("seedRequest를 받으면 자동으로 펼쳐지고 AI 3D image-to-3d 모드로 전환한다", async () => {
    saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS, meshyApiKey: "fixture-meshy-key" });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json([])));
    const seed = new File([new Uint8Array(64)], "prop.png", { type: "image/png" });
    publishStudioAi3dSeedRequest({ file: seed });
    render(
      <MemoryRouter>
        <StudioAdvancedAiTools userId="seed-user" />
      </MemoryRouter>,
    );

    expect(screen.getByRole("tab", { name: /AI 3D/u }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "이미지 → 3D" }).getAttribute("aria-selected")).toBe("true");
  });
});
