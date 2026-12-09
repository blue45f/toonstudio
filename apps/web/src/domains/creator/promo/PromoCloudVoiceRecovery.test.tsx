// @vitest-environment jsdom
import { TextDecoder } from "node:util";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { promoCloudVoiceInputIdentity, type PromoCloudVoiceOriginal } from "./promo-cloud-voice-cache";
import { buildPromoCloudVoiceRequest } from "./promo-cloud-voice-request";
import * as promoMedia from "./promo-media";
import { emptyPromoProject, type PromoProject } from "./promo-model";
import { PromoCloudVoiceRecovery } from "./PromoCloudVoiceRecovery";

function project(): PromoProject {
  return {
    ...emptyPromoProject(), cta: "",
    voiceStudio: {
      version: 1, captionMode: "voice", pronunciations: [],
      speakers: [{ id: "speaker", name: "화자", gender: "neutral", voiceKey: "", presetId: "natural", rate: 1, pitch: 1, volume: 0.9 }],
      clips: [{ id: "line", speakerId: "speaker", text: "Hi.", startSec: 0, durationSec: 1.5 }],
    },
  };
}
function original(current: PromoProject): PromoCloudVoiceOriginal {
  const clip = buildPromoCloudVoiceRequest(current, "gemini").clips[0];
  if (!clip) throw new Error("대사가 필요해요.");
  return { inputIdentity: promoCloudVoiceInputIdentity("gemini", clip), provider: "gemini", audioBase64: "AQIDBA==", mimeType: "audio/wav", durationSec: 1.52 };
}
function readBlob(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => { if (reader.result !== null && typeof reader.result !== "string") resolve(reader.result); else reject(new Error("파일을 읽지 못했어요.")); };
    reader.readAsArrayBuffer(blob);
  });
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("보관 원본 회복 패널", () => {
  it("20ms 초과를 표시하고 시간만 고치면 현재 배치로 보관 음성을 적용한다", () => {
    const current = project();
    const onApply = vi.fn();
    const retained = original(current);
    const view = render(<PromoCloudVoiceRecovery project={current} geminiVoice="Kore" disabled={false} originals={[retained]} onApply={onApply} onClear={vi.fn()} />);
    expect(screen.getByText("실제 1.52초 · 배정 1.50초")).toBeTruthy();
    expect(screen.getByText(/배정 구간보다 0\.02초 길어요/u)).toBeTruthy();
    expect(screen.getByText(/현재 탭 메모리에만 보관돼요/u)).toBeTruthy();
    if (!current.voiceStudio) throw new Error("대사 설정이 필요해요.");
    const retimed = { ...current, voiceStudio: { ...current.voiceStudio, clips: current.voiceStudio.clips.map((clip) => ({ ...clip, startSec: 3, durationSec: 2 })) } };
    view.rerender(<PromoCloudVoiceRecovery project={retimed} geminiVoice="Kore" disabled={false} originals={[retained]} onApply={onApply} onClear={vi.fn()} />);
    expect(screen.queryByText(/배정 구간보다/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Gemini 보관한 음성 적용" }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith(buildPromoCloudVoiceRequest(retimed, "gemini"));
  });

  it("음색·대사·화자 연출·발음이 바뀌면 예전 원본을 현재 대사에 적용하지 않는다", () => {
    const current = project();
    const studio = current.voiceStudio;
    if (!studio) throw new Error("대사 설정이 필요해요.");
    const retained = original(current);
    const onApply = vi.fn();
    const element = (value: PromoProject, voice = "Kore") => <PromoCloudVoiceRecovery project={value} geminiVoice={voice} disabled={false} originals={[retained]} onApply={onApply} onClear={vi.fn()} />;
    const view = render(element(current));
    const variants = [
      { ...current, voiceStudio: { ...studio, clips: studio.clips.map((clip) => ({ ...clip, text: "Bye." })) } },
      { ...current, voiceStudio: { ...studio, speakers: studio.speakers.map((speaker) => ({ ...speaker, gender: "female" as const })) } },
      { ...current, voiceStudio: { ...studio, pronunciations: [{ id: "p", source: "Hi", spoken: "Hello" }] } },
    ];
    for (const changed of variants) {
      view.rerender(element(changed));
      const button = screen.getByRole<HTMLButtonElement>("button", { name: "Gemini 보관한 음성 적용" });
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    view.rerender(element(current, "Aoede"));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Gemini 보관한 음성 적용" }).disabled).toBe(true);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "원본 1 다운로드" })).toBeTruthy();
  });

  it("요청과 다른 실제 공급자가 기록되어도 요청 identity에 맞는 원본을 적용할 수 있다", () => {
    const current = project();
    render(<PromoCloudVoiceRecovery project={current} geminiVoice="Kore" disabled={false} originals={[{ ...original(current), provider: "deepgram" }]} onApply={vi.fn()} onClear={vi.fn()} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Gemini 보관한 음성 적용" }).disabled).toBe(false);
  });

  it("오디오 원본 바이트를 바꾸지 않고 내려받는다", async () => {
    const download = vi.spyOn(promoMedia, "downloadPromoBlob").mockImplementation(() => undefined);
    const current = project();
    render(<PromoCloudVoiceRecovery project={current} geminiVoice="Kore" disabled={false} originals={[original(current)]} onApply={vi.fn()} onClear={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "원본 1 다운로드" }));
    const file = download.mock.calls[0]?.[0];
    if (!file) throw new Error("내려받을 파일이 필요해요.");
    expect(new Uint8Array(await readBlob(file))).toEqual(Uint8Array.from([1, 2, 3, 4]));
    expect(download.mock.calls[0]?.[1]).toBe("toonstudio-gemini-original-1.wav");
  });

  it("잘못된 base64도 원문 JSON으로 내려받고 목록 비우기는 별도 확인을 받는다", async () => {
    const download = vi.spyOn(promoMedia, "downloadPromoBlob").mockImplementation(() => undefined);
    const onClear = vi.fn();
    const current = project();
    const retained = { ...original(current), audioBase64: "%%%" };
    render(<PromoCloudVoiceRecovery project={current} geminiVoice="Kore" disabled={false} originals={[retained]} onApply={vi.fn()} onClear={onClear} />);
    fireEvent.click(screen.getByRole("button", { name: "원본 1 다운로드" }));
    const file = download.mock.calls[0]?.[0];
    if (!file) throw new Error("내려받을 파일이 필요해요.");
    expect(file.type).toBe("application/json");
    expect(JSON.parse(new TextDecoder().decode(await readBlob(file)))).toEqual(retained);
    expect(screen.getByText(/재생 가능한 음성 파일은 아니에요/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "보관 목록 비우기" }));
    expect(onClear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "원본을 저장했어요. 목록 비우기" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
