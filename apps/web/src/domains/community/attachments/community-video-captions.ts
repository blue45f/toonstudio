import type { CommunityAttachment } from "@toonstudio/contracts/community-attachments";

type NamedAttachment = Pick<CommunityAttachment, "fileName" | "contentType">;

/** 원고.txt처럼 우연히 영상과 이름이 같은 문서는 자동으로 읽지 않는다. */
export function videoCaptionFile<T extends NamedAttachment>(video: NamedAttachment, files: readonly T[]): T | undefined {
  if (!video.contentType.startsWith("video/")) return undefined;
  const stem = video.fileName.slice(0, video.fileName.lastIndexOf("."));
  const videos = files.filter((item) => item.contentType.startsWith("video/")
    && item.fileName.slice(0, item.fileName.lastIndexOf(".")) === stem);
  const captions = files.filter((item) => item.contentType === "text/plain"
    && item.fileName.slice(0, -8) === stem && item.fileName.slice(-8).toLowerCase() === ".vtt.txt");
  return videos.length === 1 && captions.length === 1 ? captions[0] : undefined;
}

export interface CommunityCaptions {
  readonly vtt: string;
  readonly transcript: string;
}

function timestampMillis(timestamp: string): number | null {
  const match = /^(?:(\d{2,4}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/u.exec(timestamp);
  if (!match) return null;
  return ((Number(match[1] ?? 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 + Number(match[4]);
}

function plainText(payload: string): string {
  // 모션 웹툰에서 내보낸 화자 이름은 대사 앞에 남긴다.
  return payload.replace(/<v[ \t]+([^<>\n]+)>/gu, "$1: ").replace(/<\/?v>/gu, "")
    .replace(/<\/?(?:b|i|u)>/gu, "")
    .replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/&nbsp;/gu, "\u00a0")
    .replace(/&amp;/gu, "&")
    // 서식만 들어 있던 줄이 새 WebVTT 블록을 만들지 않도록 빈 줄을 제거한다.
    .split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
}

/** 시간과 평문만 새 트랙에 쓴다. 원본 스타일·위치 설정·리소스 참조는 전달하지 않는다. */
export function parseCommunityCaptions(source: string): CommunityCaptions | null {
  if (source.length > 1024 * 1024 || source.includes("\0")) return null;
  const lines = source.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n").split("\n", 25_001);
  if (lines.length > 25_000) return null;
  const header = lines[0];
  if (!/^WEBVTT(?:[ \t].*)?$/u.test(header) || header.includes("-->") || lines[1]?.trim() !== "") return null;
  const blocks: string[] = [];
  const transcript: string[] = [];
  let previousStart = -1;
  let index = 2;
  while (index < lines.length) {
    if (!lines[index].trim()) { index++; continue; }
    const start = index;
    while (index < lines.length && lines[index].trim()) index++;
    const first = lines[start];
    if (/^NOTE(?:[ \t]|$)/u.test(first)) continue;
    if (first === "STYLE" || first === "REGION" || blocks.length >= 5_000) return null;
    const timing = first.includes("-->") ? start : start + 1;
    if (timing + 1 >= index) return null;
    const match = /^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t]+.*)?$/u.exec(lines[timing]);
    if (!match) return null;
    const from = timestampMillis(match[1]);
    const to = timestampMillis(match[2]);
    if (from === null || to === null || from < previousStart || from >= to) return null;
    previousStart = from;
    const payload = lines.slice(timing + 1, index).join("\n");
    if (payload.length > 4_096 || payload.includes("-->")) return null;
    const text = plainText(payload);
    if (!text) return null;
    const safeText = text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
    blocks.push(match[1] + " --> " + match[2] + "\n" + safeText);
    transcript.push(match[1] + "  " + text);
  }
  return blocks.length ? { vtt: "WEBVTT\n\n" + blocks.join("\n\n") + "\n", transcript: transcript.join("\n\n") } : null;
}
