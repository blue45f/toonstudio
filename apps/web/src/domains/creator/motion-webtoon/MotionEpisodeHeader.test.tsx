// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MotionEpisodeHeader } from "./MotionEpisodeHeader";
import { MotionWebtoonEditor } from "./MotionWebtoonEditor";
import { readMotionCutImages } from "./motion-cut-images";
import { MOTION_IMAGE_MAX_BYTES } from "./motion-episode-validation";
import type { MotionEpisode } from "./motion-webtoon-model";

const empty: MotionEpisode = { id: "drawing", titleKo: "편지", titleEn: "Letter", cuts: [], characters: [] };

function sampleFile(path: string) {
  const data = new Uint8Array(readFileSync("apps/web/public/" + path));
  const file = new File([data], basename(path), { type: "image/webp" });
  Object.defineProperty(file, "arrayBuffer", { value: vi.fn(async () => data.buffer) });
  return { file, url: "data:image/webp;base64," + Buffer.from(data).toString("base64") };
}

function choose(files: File[]) {
  fireEvent.change(screen.getByLabelText("그림 불러오기", { selector: "input" }), { target: { files } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("기기에서 컷 그림 불러오기", () => {
  it("한 번에 선택한 그림을 순서대로 한 번만 반영하고 새 주소 확정 전에는 원본을 유지한다", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn()
      .mockResolvedValueOnce({ width: 960, height: 750, close })
      .mockResolvedValueOnce({ width: 960, height: 840, close }));
    const first = sampleFile("assets/studio/samples/rain-harbour-colour.webp");
    const second = sampleFile("assets/studio/samples/rain-letter-colour.webp");
    const onChange = vi.fn<(next: MotionEpisode) => void>();
    render(<MotionWebtoonEditor initialEpisode={empty} onChange={onChange} />);
    choose([first.file, second.file]);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    const loaded = onChange.mock.calls[0]![0];
    expect(loaded.id).toBe(empty.id);
    expect(new Set(loaded.cuts.map((cut) => cut.id)).size).toBe(2);
    expect(loaded.cuts.map((cut) => cut.imageUrl)).toEqual([first.url, second.url]);
    expect(close).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText(/기기에서 불러온 그림/));
    const field = screen.getByPlaceholderText("https://…");
    expect(field.getAttribute("value")).toBe("");
    const replace = screen.getByRole("button", { name: "그림 교체" });
    fireEvent.change(field, { target: { value: "https://" } });
    expect(replace.hasAttribute("disabled")).toBe(true);
    fireEvent.change(field, { target: { value: "https://example.org/letter.webp" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.click(replace);
    expect(onChange.mock.calls[1]![0].cuts.map((cut) => cut.imageUrl)).toEqual(["https://example.org/letter.webp", second.url]);
  });

  it("여러 장 중 하나라도 손상됐으면 기존 컷을 그대로 두고 다시 고를 수 있다", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 720, height: 1280, close: vi.fn() }));
    const valid = sampleFile("brand/ink-tide/cuts/whale-sunset.webp");
    const invalid = new File(["bad"], "bad.webp", { type: "image/webp" });
    Object.defineProperty(invalid, "arrayBuffer", { value: async () => new Uint8Array([1, 2, 3]).buffer });
    const onChange = vi.fn<(next: MotionEpisode) => void>();
    render(<MotionWebtoonEditor initialEpisode={empty} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "샘플 3컷 자동 연출" }));
    const prior = onChange.mock.calls[0]![0];
    choose([valid.file, invalid]);
    expect(await screen.findByText(/열 수 없는 그림/)).toBeTruthy();
    expect(onChange).toHaveBeenCalledTimes(1);
    choose([valid.file]);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    const next = onChange.mock.calls[1]![0];
    expect(next.cuts.slice(0, 3)).toEqual(prior.cuts);
    expect(next.cuts[3]?.imageUrl).toBe(valid.url);
    expect(screen.queryByText(/열 수 없는 그림/)).toBeNull();
  });

  it("파일 개수, 형식, 개별·누적 용량은 읽기 전에 확인한다", async () => {
    const file = sampleFile("brand/ink-tide/cuts/whale-sunset.webp").file;
    const check = (files: File[]) => readMotionCutImages(empty, files, new AbortController().signal);
    expect(await check(Array<File>(501).fill(file))).toEqual({ ok: false, reason: "count" });
    expect(await check([new File(["svg"], "x.svg", { type: "image/svg+xml" })])).toEqual({ ok: false, reason: "file" });
    const large = new File(["x"], "x.png", { type: "image/png" });
    Object.defineProperty(large, "size", { value: MOTION_IMAGE_MAX_BYTES + 1 });
    expect(await check([large])).toEqual({ ok: false, reason: "file" });
    Object.defineProperty(file, "size", { value: MOTION_IMAGE_MAX_BYTES });
    expect(await check(Array<File>(11).fill(file))).toEqual({ ok: false, reason: "total" });
    expect(file.arrayBuffer).not.toHaveBeenCalled();
  });

  it("읽기 도중 회차가 바뀌면 늦게 도착한 그림은 추가하지 않는다", async () => {
    const read = Promise.withResolvers<ArrayBuffer>();
    const { file } = sampleFile("brand/ink-tide/scenes/devices-small.webp");
    const data = await file.arrayBuffer();
    vi.mocked(file.arrayBuffer).mockClear().mockReturnValueOnce(read.promise);
    const props = { onImages: vi.fn(), onAddBlank: vi.fn(), onDirect: vi.fn(), onSamples: vi.fn(), onBook: vi.fn() };
    const { rerender } = render(<MotionEpisodeHeader episode={empty} {...props} />);
    choose([file]);
    await waitFor(() => expect(file.arrayBuffer).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "그림 불러오기" }).hasAttribute("disabled")).toBe(true);
    rerender(<MotionEpisodeHeader episode={{ ...empty, id: "another" }} {...props} />);
    await act(async () => { read.resolve(data); await read.promise; });
    expect(props.onImages).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "그림 불러오기" }).hasAttribute("disabled")).toBe(false);
  });

  it("빈 원고로 샘플을 체험해도 이전 제목과 식별자를 복구한다", () => {
    const onChange = vi.fn<(next: MotionEpisode) => void>();
    render(<MotionWebtoonEditor initialEpisode={empty} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "샘플 3컷 자동 연출" }));
    fireEvent.click(screen.getByRole("button", { name: "이전 회차로 되돌리기" }));
    expect(onChange.mock.calls.at(-1)?.[0]).toEqual(empty);
    expect(screen.getByRole("button", { name: "그림 불러오기" })).toBeTruthy();
  });
});
