/** 작성자가 입력한 전체 대사만 자막으로 표시한다. 음성 인식이나 단어별 타이밍을 가장하지 않는다. */
export function lipSyncPreviewCaptions(text: string, durationSec: number): Blob | null {
  if (!text.trim() || !Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 180) return null;
  const milliseconds = Math.ceil(durationSec * 1000);
  const minutes = Math.floor(milliseconds / 60_000).toString().padStart(2, "0");
  const seconds = Math.floor(milliseconds / 1000 % 60).toString().padStart(2, "0");
  const fraction = (milliseconds % 1000).toString().padStart(3, "0");
  const escaped = text.trim().replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\n\s*\n/gu, "\n");
  return new Blob([`WEBVTT\n\n00:00:00.000 --> 00:${minutes}:${seconds}.${fraction}\n${escaped}\n`], { type: "text/vtt" });
}
