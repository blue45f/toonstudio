// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "@/domains/auth/public/session/auth-session-state";
import type { EpisodeSequenceDraft } from "../story-continuation";
import { StudioEpisodeSequence } from "../StudioEpisodeSequence";

const device = vi.hoisted(() => ({
  load: vi.fn(), raster: vi.fn(), dispose: vi.fn(), detect: vi.fn(), ocr: vi.fn(), create: vi.fn(), release: vi.fn(),
}));

vi.mock("../../panel-detect/panel-source-image", async importOriginal => ({
  ...await importOriginal<typeof import("../../panel-detect/panel-source-image")>(), loadPanelSourceImage: device.load,
}));
vi.mock("../../panel-detect/panel-detect-client", () => ({ detectPanelsInBackground: device.detect }));
vi.mock("../../onnx-comic-ocr/studio-comic-ocr-runtime", () => ({ readStudioComicOcrImage: device.ocr }));

const source = { title: "8화", number: 9, body: "장면 1 — 정류장\n하은: 내 우산 가져갔어?", synopsis: "", logline: "" };
const create = vi.fn<(drafts: readonly EpisodeSequenceDraft[]) => boolean>();
const cancel = vi.fn();
const selection = { projectId: "cloud", sourceId: "rain", source, available: 90, canAppend: true, onCreate: create, onCancel: cancel };
const example = "1화\n컷 1 시계가 멎는다.\n2화\n1컷 오직내원고: 이 목소리는\n2컷 오직내원고: 누구야?";
const page = (n: number) => ({
  width: 100, height: 400, level: "high", undetectable: [], panels: Array.from({ length: n }, (_, i) => ({
    x: 0, y: i * 100, width: 100, height: 95, level: "high", warnings: [], order: i + 1,
  })),
});
const first = new File(["1"], "2.png", { type: "image/png" });
const last = new File(["2"], "10.png", { type: "image/png" });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const fill = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const reportReady = (count: number) => screen.findByText(`분석한 원고 ${count}편`, {}, { timeout: 8000 });

async function open() {
  const view = render(<StudioEpisodeSequence {...selection} />);
  click("웹툰·대본 분석");
  await screen.findByRole("region", { name: "원고 분석" }, { timeout: 8000 });
  return view;
}

async function paste(text = example) {
  const view = await open();
  click("여러 화 붙여넣기");
  fill("분석할 대본", text);
  click("원고 분석하기");
  return view;
}

const rights = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /내가 권리를 가진/ });
const pick = (...files: File[]) => fireEvent.change(field("원고 이미지 선택"), { target: { files } });
async function images() {
  const view = await open();
  click("웹툰 이미지");
  pick(last, first);
  fireEvent.click(rights());
  return view;
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  create.mockReturnValue(true);
  device.load.mockResolvedValue({ dispose: device.dispose, readRaster: device.raster });
  device.raster.mockResolvedValue({ width: 100, height: 400 });
  device.detect.mockResolvedValue(page(2));
  device.create.mockReturnValue("blob:locally-read");
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = device.create;
    static revokeObjectURL = device.release;
  });
});

afterEach(() => {
  cleanup();
  window.dispatchEvent(new Event("pagehide"));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("분석한 회차에서 편집 가능한 대본으로", () => {
  it("세 화에서 고른 지문은 그 화에만 남기고 다섯 화로 늘려 고정한 분량과 함께 저장한다", async () => {
    await paste("1컷 민아: 일어났어?\n2컷 연우: 벌써 아침이야?\n3컷 햇빛이 비친다.");
    await reportReady(1);
    fill("1번째 원고 참고할 컷 수", "10");
    fireEvent.click(screen.getByText(/원고 호흡을 연출 지문으로/u));
    fill("9화 연출 지문", "exchange");
    click("이 분량으로 3편 미리보기");
    const line = "대답이 나오기 전에 살짝 움직이는 눈썹을 짧게 잡는다.";
    const script = field("회차별 대본").value;
    expect(script).toContain(line);
    fill("11화 목표 컷 수", "14");
    fireEvent.click(screen.getByText(/편수 조절/u));
    fill("전체 편수", "5");
    click("편수 적용");
    click("총 컷 수로 나누기");
    expect(field("11화 컷 수 고정").checked).toBe(true);
    fill("5편 총 컷 수", "60");
    fireEvent.click(field("지금 분량 비율 유지"));
    click("바뀔 컷 수 확인");
    click("목차에 반영");
    expect(field("회차별 대본").value).toBe(script);
    expect(create).not.toHaveBeenCalled();
    click("대본 5편 추가");
    const drafts = create.mock.calls[0]?.[0];
    expect(drafts?.map(draft => draft.targetCutCount)).toEqual([12, 12, 14, 11, 11]);
    expect(drafts?.filter(draft => draft.body.includes(line)).map(draft => draft.episodeNumber)).toEqual([9]);
    expect(JSON.stringify(drafts)).not.toMatch(/벌써 아침이야|민아:|햇빛이 비친다/u);
  });

  it("작가가 고른 한 화의 지문만 추가하고 저장 실패 뒤에도 지문 수정과 앞뒤 화를 보존한다", async () => {
    await paste("1컷 가로등이 켜진다.\n2컷 유리창에 비친다.\n3컷 빗물이 한 줄 흐른다.");
    await reportReady(1);
    fill("회차별 사건", "내가 쓴 첫 사건\n직접 적은 두 번째 사건");
    fill("마지막 화의 끝 장면", "누군가 손을 든다.");
    const summary = screen.getByText(/원고 호흡을 연출 지문으로/u);
    fireEvent.click(summary);
    expect(field("10화 연출 지문").value).toBe("");
    click("3편에 추천 지문 선택");
    expect(field("9화 연출 지문").value).toBe("silent");
    click("지문 선택 해제");
    fill("10화 연출 지문", "silent");
    expect(summary.textContent).toContain("1편 선택");
    const line = "손에 들어간 힘이 풀린다. 이 순간에는 글자를 넣지 않는다.";
    expect(screen.getByText(line)).toBeTruthy();
    click("이 분량으로 3편 미리보기");
    click("10화 편집");
    const body = field("회차별 대본").value;
    expect(body).toContain(line);
    expect(body).toContain("직접 적은 두 번째 사건");
    fill("회차별 대본", body.replace(line, "내가 고쳐 쓴 표정."));
    create.mockReturnValueOnce(false);
    click("대본 3편 추가");
    expect(field("회차별 대본").value).toContain("내가 고쳐 쓴 표정.");
    click("대본 3편 추가");
    const saved = create.mock.calls[1]?.[0];
    expect(saved?.[0]?.body).toContain("내가 쓴 첫 사건");
    expect(saved?.[1]?.body).toContain("내가 고쳐 쓴 표정.");
    expect(saved?.[2]?.body.endsWith("누군가 손을 든다.")).toBe(true);
    expect(saved?.map(item => item.targetCutCount)).toEqual([3, 3, 3]);
    expect(JSON.stringify(saved)).not.toMatch(/가로등|유리창에|빗물이|말풍선 없이|내딛다|variation|rhythm/u);
  });

  it("기본 컷 수를 줄이거나 원고를 다시 읽으면 선택을 버리고 확인한 지문만 쓴다", async () => {
    await paste("5컷 주연: 누구야?\n6컷 주연: 비켜!\n7컷 불이 꺼진다.");
    await reportReady(1);
    fill("한 화 기본 컷 수", "9");
    const openRhythm = () => fireEvent.click(screen.getByText(/원고 호흡을 연출 지문으로/u));
    openRhythm();
    fill("9화 연출 지문", "exchange");
    expect(button("연출 지문으로 3편 미리보기").disabled).toBe(false);
    fill("한 화 기본 컷 수", "2");
    expect(screen.queryByText(/원고 호흡을 연출 지문으로/u)).toBeNull();
    fill("한 화 기본 컷 수", "9");
    openRhythm();
    expect(field("9화 연출 지문").value).toBe("");
    fill("9화 연출 지문", "exchange");
    fill("분석할 대본", "1컷 하늘\n2컷 바다\n3컷 숲");
    click("원고 분석하기");
    await reportReady(1);
    openRhythm();
    expect(field("9화 연출 지문").value).toBe("");
    fill("9화 연출 지문", "silent");
    click("연출 지문으로 3편 미리보기");
    click("대본 3편 추가");
    const saved = create.mock.calls[0]?.[0];
    expect(saved?.[0]?.body).toContain("말풍선 없이 두 눈이 천천히 커지는 모습을 잡는다.");
    expect(saved?.map(item => item.targetCutCount)).toEqual([9, 9, 9]);
    expect(saved?.[0]?.body).not.toContain("주연: 누구야?");
  });

  it("세로 여백이 긴 곳을 따라 선택한 마지막 장면에만 지문을 제안한다", async () => {
    const layout = page(3);
    device.detect.mockResolvedValue({ ...layout, panels: layout.panels.map((panel, i) => ({ ...panel, y: [0, 105, 260][i] })) });
    await open();
    click("웹툰 이미지");
    pick(first);
    fireEvent.click(rights());
    click("원고 분석하기");
    await reportReady(1);
    fireEvent.click(screen.getByText(/원고 호흡을 연출 지문으로/u));
    expect(screen.getAllByText(/3컷 앞 여백 60px · 다른 여백 중앙값 10px/u)).toHaveLength(3);
    fill("9화 연출 지문", "pause");
    click("이 분량으로 3편 미리보기");
    const body = field("회차별 대본").value;
    expect(body).toMatch(/장면 3 — 마지막 순간\n시선이 멎은 자리에서 한 박자 더 비우고 다음 표정을 보여 준다\.\n.+/u);
    expect(body).not.toMatch(/60px|2\.png/u);
    expect(device.ocr).not.toHaveBeenCalled();
  });

  it("작가가 찾은 소품은 선택해야만 빈 회차에 반영하며 다른 사건과 저장 전 편집을 지킨다", async () => {
    await open();
    click("여러 화 붙여넣기");
    fill("분석할 대본", "6화\n컷 7 유리팽이집.\n8컷 예진: 거기 유리팽이를 다시 봐.\n7화\n1컷 유리팽이와 눈이 마주친다.");
    fireEvent.click(screen.getByText("내 소품 찾기"));
    fill("찾을 소품 이름", "유리팽이");
    click("원고 분석하기");
    await reportReady(2);
    const evidence = screen.getByText("내 소품이 나온 회차와 컷").closest("details");
    expect(evidence?.textContent).toContain("8컷");
    expect(evidence?.textContent).not.toContain("7컷");
    expect(evidence?.textContent).toContain("1컷");
    expect(field("빈 회차에 이어 쓸 소재").value).toBe("");
    expect(screen.queryByRole("list", { name: "소재별 사건 미리보기" })).toBeNull();
    fill("회차별 사건", "첫 사건\n내가 쓴 둘째 사건\n끝");
    expect(screen.queryByLabelText("빈 회차에 이어 쓸 소재")).toBeNull();
    expect(screen.getByText("내 소품이 나온 회차와 컷")).toBeTruthy();
    fill("회차별 사건", "\n내가 쓴 둘째 사건");
    fill("빈 회차에 이어 쓸 소재", "유리팽이");
    fill("전개 방향", "relationship");
    expect(screen.getByRole("list", { name: "소재별 사건 미리보기" }).textContent).toContain("유리팽이를 포장");
    click("이 소재와 분량으로 3편 미리보기");
    expect(create).not.toHaveBeenCalled();
    fill("회차별 대본", field("회차별 대본").value + "\n내가 더한 문장");
    click("대본 3편 추가");
    const drafts = create.mock.calls[0]?.[0];
    expect(drafts?.[0]?.body).toContain("유리팽이를 포장");
    expect(drafts?.[0]?.body).toContain("내가 더한 문장");
    expect(drafts?.[1]?.body).toContain("내가 쓴 둘째 사건");
    expect(JSON.stringify(drafts)).not.toContain("거기 유리팽이를 다시 봐.");
    expect(drafts?.map(d => d.targetCutCount)).toEqual([2, 1, 2]);
  });

  it("잘못된 이름과 못 찾은 소품, 원고 변경 뒤에는 이전 제안을 쓰지 않는다", async () => {
    await open();
    click("여러 화 붙여넣기");
    fill("분석할 대본", "컷 1 사진을 본다.");
    fireEvent.click(screen.getByText("내 소품 찾기"));
    fill("찾을 소품 이름", "사진: 잘 봐");
    expect(button("원고 분석하기").disabled).toBe(true);
    fill("찾을 소품 이름", "사진");
    click("원고 분석하기");
    await reportReady(1);
    expect(screen.getAllByRole("option", { name: /^사진 ·/ })).toHaveLength(1);
    fill("빈 회차에 이어 쓸 소재", "사진");
    fill("찾을 소품 이름", "은제 도장");
    expect(screen.queryByLabelText("빈 회차에 이어 쓸 소재")).toBeNull();
    click("원고 분석하기");
    await reportReady(1);
    expect(screen.getByText(/‘은제 도장’ 소품이 나온 대목을 찾지 못했어요/)).toBeTruthy();
    expect(screen.queryByRole("option", { name: /내 소품/ })).toBeNull();
    click("현재 대본");
    expect(field("찾을 소품 이름").value).toBe("");
    expect(create).not.toHaveBeenCalled();
  });

  it("여러 장을 한 화로 묶어 대본을 복원하면서 신뢰할 수 있는 말풍선에서만 소품을 찾는다", async () => {
    await images();
    expect(screen.queryByLabelText("찾을 소품 이름")).toBeNull();
    fireEvent.click(field("기기에서 말풍선 글자도 읽기"));
    fireEvent.click(field("읽은 대사를 컷별 대본으로 정리"));
    fireEvent.click(screen.getByText("내 소품 찾기"));
    fill("찾을 소품 이름", "은제 도장");
    const block = { kind: "bubble-text", textBox: { x1: 5, x2: 70, y1: 10, y2: 50 }, text: "은제\n도장을 잘 봐." };
    const ocr = { width: 100, height: 400, bubbles: 1, skippedVertical: 0, skippedEmpty: 0 };
    device.ocr.mockResolvedValueOnce({ ...ocr, blocks: [{ ...block, confidence: 0.25 }] })
      .mockResolvedValueOnce({ ...ocr, blocks: [{ ...block, confidence: 0.99 }] });
    click("원고 분석하기");
    await reportReady(1);
    const evidence = screen.getByText("내 소품이 나온 회차와 컷").closest("details");
    expect(evidence?.textContent).toContain("3컷");
    expect(evidence?.textContent).not.toContain("1컷");
    expect(field("컷별로 정리한 대본").value).toContain("3컷\n“은제 도장을 잘 봐.”");
    fireEvent.click(rights());
    expect(screen.queryByText("내 소품이 나온 회차와 컷")).toBeNull();
    expect(screen.queryByLabelText("컷별로 정리한 대본")).toBeNull();
  });

  it("반복 소재의 근거를 확인하고 빈 회차에만 제안한 사건을 반영한다", async () => {
    await paste("1화\n컷 5 비가 온다.\n컷 6 나침반이 놓여 있다.\n2화\n컷 1 민아: 나침반을 잘 봐.\n컷 2 물결이 일렁인다.");
    await reportReady(2);
    fill("전개 방향", "clue");
    fill("회차별 사건", "\n중간에 직접 쓴 부분");
    fill("마지막 화의 끝 장면", "밖에서 종이 울린다.");
    fill("빈 회차에 이어 쓸 소재", "나침반");
    expect(screen.getByRole("option", { name: "나침반 · 원고 2편에서 발견" })).toBeTruthy();
    const evidence = screen.getByText("소재가 나온 회차와 컷").closest("details");
    expect(evidence?.textContent).toContain("6컷");
    expect(evidence?.textContent).toContain("1컷");
    const proposed = within(screen.getByRole("list", { name: "소재별 사건 미리보기" })).getAllByRole("listitem");
    expect(proposed).toHaveLength(2);
    expect(proposed.map(item => item.querySelector("strong")?.textContent)).toEqual(["9화", "11화"]);
    const actions = proposed.map(item => item.textContent?.split(" · ")[1] ?? "");
    expect(actions.every(Boolean)).toBe(true);
    click("이 소재와 분량으로 3편 미리보기");
    click("대본 3편 추가");
    const drafts = create.mock.calls[0]?.[0];
    expect(drafts?.[0]?.body).toContain(actions[0]);
    expect(drafts?.[1]?.body).toContain("중간에 직접 쓴 부분");
    expect(drafts?.[2]?.body).toContain(actions[1]);
    expect(drafts?.[2]?.body.endsWith("밖에서 종이 울린다.")).toBe(true);
    expect(JSON.stringify(drafts)).not.toContain("나침반을 잘 봐");
  });

  it("사용자가 정한 기본 분량으로도 소재를 쓰고 방향이 달라지면 근거 없는 선택을 지운다", async () => {
    await paste("컷 1 나침반을 찾는다.");
    await reportReady(1);
    fill("전개 방향", "clue");
    fill("빈 회차에 이어 쓸 소재", "나침반");
    fill("한 화 기본 컷 수", "8");
    expect(button("이 소재로 3편 미리보기").disabled).toBe(false);
    fill("전개 방향", "relationship");
    expect(screen.queryByText("이 소재로 3편 미리보기")).toBeNull();
    fill("전개 방향", "clue");
    expect(field("빈 회차에 이어 쓸 소재").value).toBe("");
    fill("빈 회차에 이어 쓸 소재", "나침반");
    click("이 소재로 3편 미리보기");
    click("대본 3편 추가");
    const drafts = create.mock.calls[0]?.[0];
    expect(drafts?.map(row => row.targetCutCount)).toEqual([8, 8, 8]);
    expect(drafts?.[0]?.body).toContain("나침반");
  });

  it("3편에서 5편으로 늘리면 작가가 고친 컷 수를 지키고 새 회차만 기존 분량으로 이어 간다", async () => {
    await paste();
    await reportReady(2);
    click("이 분량으로 3편 미리보기");
    fill("10화 목표 컷 수", "9");
    fireEvent.click(screen.getByText(/편수 조절/));
    fill("전체 편수", "5");
    click("편수 적용");
    click("대본 5편 추가");
    expect(create.mock.calls[0]?.[0].map(draft => draft.targetCutCount)).toEqual([1, 9, 1, 2, 1]);
  });

  it("선택한 사건과 분량만 반영하고 저장 실패 뒤 재시도해도 자료의 문구는 섞지 않는다", async () => {
    await open();
    click("5화");
    fill("회차별 사건", "\n작가가 직접 적은 둘째 사건");
    fill("마지막 화의 끝 장면", "빈 우산꽂이가 쓰러진다.");
    click("여러 화 붙여넣기");
    fill("분석할 대본", example);
    click("원고 분석하기");
    await reportReady(2);
    click("9화의 빈 사건에 넣기");
    expect(field("회차별 사건").value).toBe("대답을 기다리는데, 엉뚱한 사람이 먼저 손을 든다.\n작가가 직접 적은 둘째 사건");
    expect(screen.queryByRole("button", { name: "9화의 빈 사건에 넣기" })).toBeNull();
    fill("1번째 원고 참고할 컷 수", "9");
    expect(create).not.toHaveBeenCalled();
    click("이 분량으로 5편 미리보기");
    expect(field("9화 목표 컷 수").value).toBe("9");
    expect(field("10화 목표 컷 수").value).toBe("2");
    fill("11화 목표 컷 수", "8");
    create.mockReturnValueOnce(false);
    click("대본 5편 추가");
    expect(screen.getByText(/저장하지 못했어요/)).toBeTruthy();
    click("대본 5편 추가");
    const drafts = create.mock.calls[1]?.[0];
    expect(drafts?.map(draft => draft.targetCutCount)).toEqual([9, 2, 8, 2, 9]);
    expect(drafts?.[1]?.body).toContain("작가가 직접 적은 둘째 사건");
    expect(drafts?.[4]?.body).toContain("빈 우산꽂이가 쓰러진다.");
    expect(JSON.stringify(drafts)).not.toContain("오직내원고");
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain("오직내원고");
    expect(source.body).toBe("장면 1 — 정류장\n하은: 내 우산 가져갔어?");
  });

  it("회차 수와 총량을 바꿀 때 다시 계산하고 직접 정한 기본 컷 수를 지킨다", async () => {
    await paste();
    await reportReady(2);
    fill("회차별 사건", "내 첫 사건");
    expect(screen.queryByRole("button", { name: "9화의 빈 사건에 넣기" })).toBeNull();
    click("가운데 값으로 통일");
    expect(screen.getByText("새 대본 합계 6컷")).toBeTruthy();
    click("총 컷 수 나누기");
    fill("새 대본에 쓸 총 컷 수", "3");
    fill("추가할 회차 수", "7");
    expect(button("이 분량으로 7편 미리보기").disabled).toBe(true);
    fill("새 대본에 쓸 총 컷 수", "109");
    expect(screen.getByText("새 대본 합계 109컷")).toBeTruthy();
    fill("한 화 기본 컷 수", "7");
    expect(screen.queryByText("이 분량으로 7편 미리보기")).toBeNull();
    click("전개와 대본 미리보기");
    click("대본 7편 추가");
    expect(create.mock.calls[0]?.[0].map(item => item.targetCutCount)).toEqual(Array(7).fill(7));
  });

  it("컷 표시가 없으면 확인 후 적용하고 원고를 고치면 이전 분석을 지운다", async () => {
    const view = await open();
    click("원고 분석하기");
    await reportReady(1);
    const preview = "이 분량으로 3편 미리보기";
    const confirm = () => fireEvent.click(screen.getByRole("checkbox", { name: /추정치/ }));
    expect(button(preview).disabled).toBe(true);
    confirm();
    expect(button(preview).disabled).toBe(false);
    fill("1번째 원고 참고할 컷 수", "181");
    confirm();
    expect(button(preview).disabled).toBe(true);
    fill("1번째 원고 참고할 컷 수", "12");
    expect(button(preview).disabled).toBe(true);
    view.rerender(<StudioEpisodeSequence {...selection} source={{ ...source, body: "달라진 원고" }} />);
    expect(screen.queryByText(preview)).toBeNull();
    click("웹툰·대본 분석");
    expect(screen.queryByText(preview)).toBeNull();
    click("취소");
    expect(cancel).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
  });

  it("자료만 바꾸거나 취소하면 대본을 편집한 것으로 보지 않는다", async () => {
    await paste();
    await reportReady(2);
    fill("분석할 대본", "1화\n2화\n대사");
    expect(screen.queryByText("분석한 원고 2편")).toBeNull();
    click("원고 분석하기");
    await screen.findByText(/제목만 있는 회차/);
    click("취소");
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe("이미지 분석 경계", () => {
  it("허락을 확인하고 파일을 숫자 순으로 읽는다. 기기 인식은 선택 사항이다", async () => {
    await images();
    pick(last, first);
    expect(rights().checked).toBe(false);
    expect(button("원고 분석하기").disabled).toBe(true);
    expect(device.load).not.toHaveBeenCalled();
    fireEvent.click(rights());
    click("파일마다 한 화");
    device.detect.mockResolvedValueOnce(page(1));
    click("원고 분석하기");
    await reportReady(2);
    expect(device.load.mock.calls.map(args => args[0].name)).toEqual(["2.png", "10.png"]);
    expect(device.dispose).toHaveBeenCalledTimes(2);
    expect(device.dispose.mock.invocationCallOrder[0]).toBeLessThan(device.load.mock.invocationCallOrder[1] ?? 0);
    expect(device.ocr).not.toHaveBeenCalled();
    expect(device.create).not.toHaveBeenCalled();
    const list = within(screen.getByRole("list", { name: "회차별 분량 제안" }));
    expect(list.getAllByRole("listitem").map(item => item.textContent)).toEqual(["9화 1컷", "10화 2컷", "11화 1컷"]);
    fireEvent.click(rights());
    expect(screen.queryByText("분석한 원고 2편")).toBeNull();
    click("취소");
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("대조와 복원을 한 번에 마치고, 따로 고친 대본을 재분석해도 원문과 새 화에 섞지 않는다", async () => {
    await images();
    fill("이미지와 대조할 대본", "paste");
    const original = "8화\n1컷 서진: 저기 누구야?\n2컷 차가 지나간다.";
    fill("대조할 대본 본문", original);
    expect(screen.queryByLabelText("읽은 대사를 컷별 대본으로 정리")).toBeNull();
    fireEvent.click(field("기기에서 말풍선 글자도 읽기"));
    const option = field("읽은 대사를 컷별 대본으로 정리");
    expect(option.checked).toBe(false);
    fireEvent.click(option);
    const ocr = { width: 100, height: 400, bubbles: 1, skippedVertical: 0, skippedEmpty: 0 };
    device.ocr.mockResolvedValueOnce({ ...ocr, blocks: [] }).mockResolvedValueOnce({ ...ocr, blocks: [
      { kind: "bubble-text", confidence: 0.94, textBox: { x1: 5, x2: 70, y1: 10, y2: 50 }, text: "저기\n누구야?" },
    ] });
    click("원고 분석하기");
    await reportReady(1);
    expect(device.ocr).toHaveBeenCalledTimes(2);
    expect(screen.getByText("대본 1컷 → 이미지 3컷 · 1줄")).toBeTruthy();
    const preview = field("컷별로 정리한 대본");
    expect(preview.readOnly).toBe(true);
    expect(preview.value).toBe("1화\n1컷\n2컷\n3컷\n“저기 누구야?”\n4컷");
    const includeNames = field("대조한 대본의 화자 이름 붙이기");
    expect(includeNames.checked).toBe(false);
    fireEvent.click(includeNames);
    expect(preview.value).toBe("1화\n1컷\n2컷\n3컷\n서진: “저기 누구야?”\n4컷");
    fireEvent.click(includeNames);
    expect(preview.value).toBe("1화\n1컷\n2컷\n3컷\n“저기 누구야?”\n4컷");
    expect(device.ocr).toHaveBeenCalledTimes(2);
    click("대본 전체 선택");
    expect([preview.selectionStart, preview.selectionEnd]).toEqual([0, preview.value.length]);
    fireEvent.click(includeNames);
    const named = preview.value;
    click("복원 대본으로 열기");
    expect(field("복원 대본 본문").value).toBe(named);
    const corrected = named.replace("서진: “저기 누구야?”", "현우: 저기 서 있는 사람 누구야?");
    expect(document.activeElement).toBe(field("복원 대본 본문"));
    const copy = field("복원 대본 본문");
    copy.setSelectionRange(0, 0);
    click("다음 빈 컷 찾기");
    expect(copy.selectionStart).toBe("1화\n1컷".length);
    click("다음 빈 컷 찾기");
    expect(copy.selectionStart).toBe("1화\n1컷\n2컷".length);
    expect(screen.getByText(/1화 2컷 · 빈 컷 2\/3/u)).toBeTruthy();
    expect(copy.value).toBe(preview.value);
    fill("복원 대본 본문", corrected);
    expect(screen.queryByText(/빈 컷 2\/3/u)).toBeNull();
    click("여러 화 붙여넣기");
    expect(field("분석할 대본").value).toBe(original);
    click("복원 대본");
    expect(field("복원 대본 본문").value).toBe(corrected);
    click("원고 분석하기");
    await reportReady(1);
    expect(field("1번째 원고 참고할 컷 수").value).toBe("4");
    expect(device.ocr).toHaveBeenCalledTimes(2);
    click("이 분량으로 3편 미리보기");
    expect(screen.queryByLabelText("복원 대본 본문")).toBeNull();
    click("대본 3편 추가");
    const drafts = create.mock.calls[0]?.[0];
    expect(drafts?.map(d => d.targetCutCount)).toEqual([4, 4, 4]);
    expect(JSON.stringify([drafts, localStorage, sessionStorage])).not.toMatch(/현우|서진|누구야|2\.png/u);
  });

  it("파일마다 번호를 매기고 글자를 못 읽은 회차도 빈 컷을 남긴다. 다시 열 때는 편집 중인 글을 지키고 확인한 뒤에만 지운다", async () => {
    await images();
    click("파일마다 한 화");
    const enable = () => {
      fireEvent.click(field("기기에서 말풍선 글자도 읽기"));
      fireEvent.click(field("읽은 대사를 컷별 대본으로 정리"));
    };
    enable();
    device.ocr.mockRejectedValueOnce(new Error("failed")).mockResolvedValue({
      width: 100, height: 400, bubbles: 1, skippedVertical: 0, skippedEmpty: 0,
      blocks: [{ kind: "bubble-text", confidence: 0.91, textBox: { x1: 3, x2: 85, y1: 110, y2: 160 }, text: "다른 원고" }],
    });
    click("원고 분석하기");
    await reportReady(2);
    expect(field("컷별로 정리한 대본").value).toBe("1화\n1컷\n2컷\n2화\n1컷\n2컷\n“다른 원고”");
    click("복원 대본으로 열기");
    fill("복원 대본 본문", "내가 쓰던 문장");
    click("다음 빈 컷 찾기");
    expect(screen.getByText("번호만 남은 컷이 없어요.")).toBeTruthy();
    click("웹툰 이미지");
    pick(first);
    enable();
    expect(button("원고 분석하기").disabled).toBe(true);
    fireEvent.click(rights());
    click("원고 분석하기");
    await reportReady(1);
    expect(screen.queryByRole("button", { name: "복원 대본으로 열기" })).toBeNull();
    fireEvent.click(rights());
    expect(screen.queryByLabelText("컷별로 정리한 대본")).toBeNull();
    expect(field("읽은 대사를 컷별 대본으로 정리").checked).toBe(false);
    click("복원 대본");
    click("복원본 지우기");
    click("계속 편집");
    expect(field("복원 대본 본문").value).toBe("내가 쓰던 문장");
    click("복원본 지우기");
    click("복원본 버리기");
    expect(button("현재 대본").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "복원 대본" })).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it.each(["분석 닫기", "계정 변경", "작품 변경"])("%s 뒤 복원 대본과 직접 고친 글을 남기지 않는다", async change => {
    let revision = 1;
    vi.spyOn(auth, "getAuthSessionRevision").mockImplementation(() => revision);
    const view = await images();
    fireEvent.click(field("기기에서 말풍선 글자도 읽기"));
    fireEvent.click(field("읽은 대사를 컷별 대본으로 정리"));
    device.ocr.mockResolvedValue({ width: 100, height: 400, bubbles: 1, skippedVertical: 0, skippedEmpty: 0,
      blocks: [{ kind: "bubble-text", confidence: 0.95, textBox: { x1: 2, x2: 84, y1: 10, y2: 49 }, text: "복원검토전용" }] });
    click("원고 분석하기");
    await reportReady(1);
    click("복원 대본으로 열기");
    fill("복원 대본 본문", field("복원 대본 본문").value + "\n고친글검증");
    if (change === "계정 변경") {
      revision++;
      view.rerender(<StudioEpisodeSequence {...selection} />);
    } else if (change === "작품 변경") view.rerender(<StudioEpisodeSequence {...selection} projectId="another" />);
    else {
      click("분석 닫기");
      click("웹툰·대본 분석");
    }
    window.dispatchEvent(new Event("pagehide"));
    expect(screen.queryByLabelText("복원 대본 본문")).toBeNull();
    expect(screen.queryByRole("button", { name: "복원 대본" })).toBeNull();
    expect(JSON.stringify([localStorage, sessionStorage])).not.toMatch(/복원검토전용|고친글검증/u);
    expect(create).not.toHaveBeenCalled();
  });

  it("두 번째 장에서 취소하면 첫 장의 대사도 버리고, 파일 변경 뒤에는 다시 선택해야 한다", async () => {
    await images();
    fireEvent.click(field("기기에서 말풍선 글자도 읽기"));
    fireEvent.click(field("읽은 대사를 컷별 대본으로 정리"));
    let finish: (value: unknown) => void = () => undefined;
    const result = { width: 100, height: 400, bubbles: 1, skippedVertical: 0, skippedEmpty: 0,
      blocks: [{ kind: "bubble-text", confidence: 0.9, textBox: { x1: 3, x2: 80, y1: 10, y2: 50 }, text: "취소할 문장" }] };
    device.ocr.mockResolvedValueOnce(result).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    click("원고 분석하기");
    await waitFor(() => expect(device.ocr).toHaveBeenCalledTimes(2));
    click("분석 취소");
    await act(async () => { finish(result); });
    expect(screen.getByText(/분석을 취소했어요/)).toBeTruthy();
    expect(device.release).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText("컷별로 정리한 대본")).toBeNull();
    pick(first);
    expect(field("읽은 대사를 컷별 대본으로 정리").checked).toBe(false);
    expect(rights().checked).toBe(false);
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain("취소할 문장");
  });

  it("여러 장에서 한 줄이 나뉘어 있으면 컷 번호를 이어서 보여 주고 복원 대본에는 말풍선을 각각 남긴다", async () => {
    await images();
    fill("이미지와 대조할 대본", "paste");
    fill("대조할 대본 본문", "1컷 예진: 두고 온 반지를 찾았어?\n2컷 진우: 안을 봐!");
    fireEvent.click(field("기기에서 말풍선 글자도 읽기"));
    fireEvent.click(field("읽은 대사를 컷별 대본으로 정리"));
    const speech = (text: string, y: number) => ({
      kind: "bubble-text", confidence: 0.98, text, textBox: { x1: 5, x2: 76, y1: y, y2: y + 28 },
    });
    const ocr = { width: 100, height: 400, skippedVertical: 0, skippedEmpty: 0 };
    device.ocr.mockResolvedValueOnce({ ...ocr, bubbles: 1, blocks: [speech("안을 봐", 116)] })
      .mockResolvedValueOnce({ ...ocr, bubbles: 2, blocks: [speech("두고 온 반지를", 8), speech("찾았어?", 53)] });
    click("원고 분석하기");
    await reportReady(1);
    expect(screen.getByText("대사 1줄 연결 · 컷 번호가 다른 대사 0줄")).toBeTruthy();
    expect(screen.getByText("확인할 대사 중 말풍선이 나뉜 후보 1줄")).toBeTruthy();
    expect(screen.getByText("대본 1컷 → 이미지 3컷 · 말풍선 2개")).toBeTruthy();
    expect(field("컷별로 정리한 대본").value).toContain("3컷\n“두고 온 반지를”\n“찾았어?”\n4컷");
    expect(device.ocr).toHaveBeenCalledTimes(2);
    fireEvent.click(field("읽은 대사를 컷별 대본으로 정리"));
    expect(screen.queryByRole("list", { name: "나뉜 대사 후보" })).toBeNull();
    expect(screen.queryByLabelText("컷별로 정리한 대본")).toBeNull();
    expect(JSON.stringify([localStorage, sessionStorage])).not.toMatch(/찾았어|반지를/u);
  });

  it("컷 번호 없는 대사의 분리 후보는 순번으로 보이고 더 보기로 마지막 줄까지 확인한다", async () => {
    await images();
    pick(first);
    fireEvent.click(rights());
    fill("이미지와 대조할 대본", "paste");
    fill("대조할 대본 본문", Array.from({ length: 10 }, (_, i) => `은우: 남겨진 봉투${i + 1}`).join("\n"));
    fireEvent.click(field("기기에서 말풍선 글자도 읽기"));
    const contents = page(10);
    device.detect.mockResolvedValueOnce({ ...contents, height: 1000 });
    device.ocr.mockResolvedValueOnce({ width: 100, height: 1000, bubbles: 20, skippedVertical: 0, skippedEmpty: 0,
      blocks: contents.panels.flatMap(panel => ["남겨진", `봉투${panel.order}`].map((text, i) => ({
        kind: "bubble-text", text, confidence: 0.9,
        textBox: { x1: 5, x2: 80, y1: panel.y + 10 + 40 * i, y2: panel.y + 40 + 40 * i },
      }))),
    });
    click("원고 분석하기");
    await reportReady(1);
    const list = within(screen.getByRole("list", { name: "나뉜 대사 후보" }));
    expect(list.getAllByRole("listitem")).toHaveLength(8);
    click("나뉜 대사 더 보기");
    expect(list.getAllByRole("listitem")).toHaveLength(10);
    expect(list.getByText("대본 10번째 대사 → 이미지 10컷 · 말풍선 2개")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "나뉜 대사 더 보기" })).toBeNull();
    expect(screen.queryByLabelText("컷별로 정리한 대본")).toBeNull();
  });

  it("여러 장의 컷 번호를 이은 뒤 같은 대사 위치만 보여 주고 선택한 분량을 가져온다", async () => {
    await images();
    fill("이미지와 대조할 대본", "paste");
    fill("대조할 대본 본문", "8화\n컷 1 그늘이 걷힌다.\n컷 2 은우: 유리창에 남은 밤.\n컷 3 은우: 왔어?");
    fireEvent.click(screen.getByRole("checkbox", { name: /말풍선 글자도/ }));
    const ocr = { width: 100, height: 400, bubbles: 1, skippedVertical: 0, skippedEmpty: 0 };
    device.ocr.mockResolvedValueOnce({ ...ocr, blocks: [] }).mockResolvedValueOnce({ ...ocr, blocks: [
      { kind: "bubble-text", confidence: 0.94, textBox: { x1: 5, x2: 70, y1: 10, y2: 50 }, text: "유리창에\n남은 밤!" },
    ] });
    click("원고 분석하기");
    await reportReady(1);
    expect(screen.getByText("대본 3컷 · 이미지 4컷 감지")).toBeTruthy();
    expect(screen.getByText("대사 1줄 연결 · 컷 번호가 다른 대사 1줄")).toBeTruthy();
    expect(screen.getByText("대본 2컷 → 이미지 3컷 · 1줄")).toBeTruthy();
    expect(screen.queryByLabelText("컷별로 정리한 대본")).toBeNull();
    expect(field("1번째 원고 참고할 컷 수").value).toBe("4");
    click("1번째 원고 대본 3컷 참고하기");
    expect(field("1번째 원고 참고할 컷 수").value).toBe("3");
    click("1번째 원고 이미지 4컷 참고하기");
    expect(field("1번째 원고 참고할 컷 수").value).toBe("4");
    click("1번째 원고 대본 3컷 참고하기");
    click("이 분량으로 3편 미리보기");
    click("대본 3편 추가");
    const drafts = create.mock.calls[0]?.[0];
    expect(drafts?.map(d => d.targetCutCount)).toEqual([3, 3, 3]);
    expect(JSON.stringify([drafts, localStorage, sessionStorage])).not.toMatch(/유리창에|남은 밤|은우|2\.png/u);
    expect(device.release).toHaveBeenCalledTimes(2);
  });

  it("회차 수와 컷 번호가 맞지 않으면 이미지를 열기 전에 멈추고 다시 입력할 수 있다", async () => {
    await images();
    fill("이미지와 대조할 대본", "paste");
    expect(button("원고 분석하기").disabled).toBe(true);
    fill("대조할 대본 본문", "컷 2 비가 그친다.");
    click("원고 분석하기");
    await screen.findByText(/회차마다 1컷부터/);
    fill("대조할 대본 본문", example);
    click("원고 분석하기");
    await screen.findByText(/이미지 묶음과 대본의 편수가 달라요/);
    expect(device.load).not.toHaveBeenCalled();
    click("파일마다 한 화");
    click("원고 분석하기");
    await reportReady(2);
    expect(screen.getByText("대본 1컷 · 이미지 2컷 감지")).toBeTruthy();
    expect(screen.getByText("대본 2컷 · 이미지 2컷 감지")).toBeTruthy();
    expect(device.ocr).not.toHaveBeenCalled();
    expect(screen.queryByText(/컷 번호가 다른 대사/)).toBeNull();
    fill("1번째 원고 참고할 컷 수", "8");
    expect(screen.queryByRole("button", { name: /대본 1컷 참고하기/ })).toBeNull();
    fill("대조할 대본 본문", "1화\n1컷");
    expect(screen.queryByText(/이미지 2컷 감지/)).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("이미지별로 대조하고 글자를 읽지 못한 화에는 오류를 단정하지 않는다", async () => {
    await images();
    click("파일마다 한 화");
    fill("이미지와 대조할 대본", "paste");
    fill("대조할 대본 본문", "3화\n1컷 소리: 여기 있어.\n4화\n1컷 온유: 여기 있어.");
    fireEvent.click(screen.getByRole("checkbox", { name: /말풍선 글자도/ }));
    device.ocr.mockRejectedValueOnce(new Error("ocr")).mockResolvedValueOnce({
      width: 100, height: 400, bubbles: 1, skippedVertical: 0, skippedEmpty: 0, blocks: [
        { kind: "bubble-text", confidence: 0.98, textBox: { x1: 5, x2: 70, y1: 110, y2: 150 }, text: "여기있어" },
      ],
    });
    click("원고 분석하기");
    await reportReady(2);
    expect(screen.getByText(/대사 위치는 비교하지 않았어요/)).toBeTruthy();
    expect(screen.getByText("대본 1컷 → 이미지 2컷 · 1줄")).toBeTruthy();
    expect(screen.getAllByText(/컷 번호가 다른 대사/)).toHaveLength(1);
    fireEvent.click(rights());
    expect(screen.queryByText(/대본 1컷 → 이미지/)).toBeNull();
    expect(device.dispose).toHaveBeenCalledTimes(2);
    expect(create).not.toHaveBeenCalled();
  });

  it("현재 대본에 장면만 있으면 대사 위치를 찾고 컷 수는 그대로 둔다", async () => {
    await images();
    fill("이미지와 대조할 대본", "current");
    fireEvent.click(screen.getByRole("checkbox", { name: /말풍선 글자도/ }));
    const result = { width: 100, height: 400, bubbles: 1, skippedVertical: 0, skippedEmpty: 0 };
    device.ocr.mockResolvedValueOnce({ ...result, blocks: [] }).mockResolvedValueOnce({ ...result, blocks: [
      { kind: "bubble-text", confidence: 0.98, textBox: { x1: 5, x2: 70, y1: 110, y2: 150 }, text: "내 우산 가져갔어?" },
    ] });
    click("원고 분석하기");
    await reportReady(1);
    expect(screen.getByText("대본 1번째 대사 → 이미지 4컷")).toBeTruthy();
    expect(screen.queryByText(/컷 번호가 다른 대사/)).toBeNull();
    expect(screen.queryByRole("button", { name: /대본 1컷 참고하기/ })).toBeNull();
    expect(field("1번째 원고 참고할 컷 수").value).toBe("4");
  });

  it("인식 실패 때 컷 수는 유지하고 원본과 파일 주소를 차례로 놓는다", async () => {
    await images();
    device.ocr.mockRejectedValue(new Error("recognition"));
    fireEvent.click(screen.getByRole("checkbox", { name: /말풍선 글자도/ }));
    fireEvent.click(field("읽은 대사를 컷별 대본으로 정리"));
    click("원고 분석하기");
    await reportReady(1);
    expect(screen.getByText(/확실히 읽은 대사가 없어/)).toBeTruthy();
    expect(screen.queryByLabelText("컷별로 정리한 대본")).toBeNull();
    expect(field("1번째 원고 참고할 컷 수").value).toBe("4");
    expect(screen.getAllByText(/글자를 읽지 못해/)).toHaveLength(2);
    expect(device.release).toHaveBeenCalledTimes(2);
    expect(device.release).toHaveBeenCalledWith("blob:locally-read");
    expect(device.dispose.mock.invocationCallOrder[0]).toBeLessThan(device.ocr.mock.invocationCallOrder[0] ?? 0);
    expect(device.release.mock.invocationCallOrder[0]).toBeLessThan(device.load.mock.invocationCallOrder[1] ?? 0);
  });

  it("감지 실패 때 부분 적용하지 않고 원본을 해제한 뒤 같은 파일로 재시도한다", async () => {
    await images();
    device.detect.mockResolvedValueOnce(page(1)).mockRejectedValueOnce(new Error("broken"));
    click("원고 분석하기");
    await screen.findByText(/10.png · 컷을 찾지 못했어요/);
    expect(device.dispose).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/분석한 원고/)).toBeNull();
    click("원고 분석하기");
    await reportReady(1);
    expect(field("1번째 원고 참고할 컷 수").value).toBe("4");
  });

  it.each(["취소", "계정 변경", "원고 변경"])("%s 뒤 늦게 끝난 결과가 돌아와도 다음 파일을 읽지 않는다", async mode => {
    let revision = 1;
    vi.spyOn(auth, "getAuthSessionRevision").mockImplementation(() => revision);
    const view = await images();
    let finish: (value: unknown) => void = () => undefined;
    device.detect.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    click("원고 분석하기");
    await waitFor(() => expect(device.detect).toHaveBeenCalledOnce());
    const signal: AbortSignal = device.detect.mock.calls[0]?.[1].signal;
    if (mode === "취소") click("분석 취소");
    else if (mode === "계정 변경") {
      revision++;
      view.rerender(<StudioEpisodeSequence {...selection} />);
    } else view.rerender(<StudioEpisodeSequence {...selection} projectId="elsewhere" />);
    expect(signal.aborted).toBe(true);
    await act(async () => { finish(page(8)); });
    expect(device.dispose).toHaveBeenCalledOnce();
    expect(device.load).toHaveBeenCalledOnce();
    expect(screen.queryByText(/분석한 원고/)).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });
});
