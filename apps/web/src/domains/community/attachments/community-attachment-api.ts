import {
  CommunityAttachmentFileSchema, CommunityAttachmentIntentSchema, CommunityAttachmentSchema,
  CommunityUploadedAttachmentSchema, communityAttachmentTypeForName,
  type CommunityAttachment, type CommunityUploadedAttachment,
} from "@toonstudio/contracts/community-attachments";

import { apiFetch } from "@/platform/api";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("CommunityAttachments", ko, en);
export type CommunityAttachmentHeaders = Readonly<Record<string, string>> | undefined;
const cafePath = (slug: string) => `/api/community/cafes/${encodeURIComponent(slug)}`;

async function requireResponse(response: Response): Promise<Response> {
  if (response.ok) return response;
  let payload: unknown;
  try { payload = await response.json(); } catch { payload = null; }
  const code = payload && typeof payload === "object" && "code" in payload ? payload.code : null;
  if (code === "community_attachment_pdf_unsupported") {
    throw new Error(bi("이 PDF는 지원하지 않는 압축 객체, 암호화 또는 실행 요소가 있어요. 일반 PDF로 다시 내보내 주세요.",
      "This PDF uses unsupported compressed objects, encryption or active content. Export a regular PDF and try again."));
  }
  if (code === "community_attachment_text_not_utf8" || code === "community_attachment_text_binary") {
    throw new Error(bi("문서를 UTF-8 텍스트로 저장해 주세요.", "Save the document as UTF-8 text."));
  }
  if (code === "community_attachment_video_invalid") {
    throw new Error(bi("영상 파일 구조를 확인하지 못했어요. MP4 또는 WebM으로 다시 내보내 주세요.", "The video structure could not be verified. Export it as MP4 or WebM."));
  }
  if (response.status === 401 || response.status === 403 || response.status === 404) {
    throw new Error(bi("첨부 파일에 접근할 수 없어요. 로그인과 그룹 권한을 확인해 주세요.", "The attachment is unavailable. Check your sign-in and group access."));
  }
  if (response.status === 409) throw new Error(bi("첨부 상태가 변경됐어요. 원고는 유지돼요. 파일을 다시 선택해 주세요.", "The attachment state changed. Your draft is preserved. Select the file again."));
  if (response.status === 429) throw new Error(bi("첨부 업로드 한도에 도달했어요. 잠시 후 다시 시도해 주세요.", "The upload limit has been reached. Try again later."));
  throw new Error(bi("첨부 요청을 완료하지 못했어요. 원고는 유지돼요.", "The attachment request failed. Your draft is preserved."));
}

export function communityFileMetadata(file: File) {
  // 자막은 MIME 허용 목록을 늘리지 않고 기존 UTF-8 문서로 전송한다. 원본 바이트는 그대로 둔다.
  const fileName = /\.vtt$/iu.test(file.name) ? file.name + ".txt" : file.name;
  const contentType = communityAttachmentTypeForName(fileName);
  const parsed = CommunityAttachmentFileSchema.safeParse({ fileName, contentType, byteLength: file.size });
  if (!parsed.success) throw new Error(bi("파일 이름, 형식과 크기를 확인해 주세요. PDF·TXT·MD·VTT·MP4·WebM 파일을 지원해요.",
    "Check the file name, type and size. PDF, TXT, MD, VTT, MP4 and WebM are supported."));
  return parsed.data;
}

export async function communityAttachmentPolicy(slug: string, headers: CommunityAttachmentHeaders, signal: AbortSignal): Promise<boolean> {
  const response = await requireResponse(await apiFetch(`${cafePath(slug)}/attachment-policy`, { headers, signal }));
  const value: unknown = await response.json();
  return Boolean(value && typeof value === "object" && "available" in value && value.available === true);
}

export async function createCommunityAttachmentIntent(slug: string, file: File, operationId: string,
  headers: CommunityAttachmentHeaders, signal: AbortSignal) {
  const response = await requireResponse(await apiFetch(`${cafePath(slug)}/attachments/intents`, {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ ...communityFileMetadata(file), operationId }),
  }));
  return CommunityAttachmentIntentSchema.parse(await response.json());
}

export async function uploadCommunityAttachment(slug: string, id: string, file: File,
  headers: CommunityAttachmentHeaders, signal: AbortSignal): Promise<CommunityUploadedAttachment> {
  const expected = communityFileMetadata(file);
  const form = new FormData();
  // 브라우저가 .md 또는 .webm MIME을 모르는 경우에도 서버에서 실제 바이트를 검증한다.
  form.append("file", new Blob([file], { type: expected.contentType }), expected.fileName);
  const response = await requireResponse(await apiFetch(`${cafePath(slug)}/attachments/${encodeURIComponent(id)}/content`, {
    method: "PUT", headers, body: form, signal,
  }));
  const uploaded = CommunityUploadedAttachmentSchema.parse(await response.json());
  if (uploaded.id !== id || uploaded.fileName !== expected.fileName || uploaded.contentType !== expected.contentType
    || uploaded.byteLength !== expected.byteLength) throw new Error(bi("첨부 응답이 파일과 일치하지 않아요.", "The uploaded attachment does not match the selected file."));
  return uploaded;
}

export async function cancelCommunityAttachment(slug: string, id: string, headers: CommunityAttachmentHeaders): Promise<void> {
  const response = await apiFetch(`${cafePath(slug)}/attachments/${encodeURIComponent(id)}`, { method: "DELETE", headers });
  if (response.status === 409) {
    const payload: unknown = await response.clone().json().catch(() => null);
    // 게시 성공 응답을 잃은 초안에서도 참조를 제거할 수 있다. 게시된 원본은 서버가 보존한다.
    if (payload && typeof payload === "object" && "code" in payload && payload.code === "community_attachment_already_attached") return;
  }
  await requireResponse(response);
}

export async function readCommunityAttachment(postId: string, input: CommunityAttachment,
  headers: CommunityAttachmentHeaders, signal: AbortSignal): Promise<Blob> {
  const attachment = CommunityAttachmentSchema.parse(input);
  const expected = `/api/community/posts/${encodeURIComponent(postId)}/attachments/${encodeURIComponent(attachment.id)}/content`;
  // 저장된 외부 URL이나 다른 글의 URL을 따라가지 않는다.
  if (attachment.contentUrl !== expected) throw new Error(bi("첨부 주소가 유효하지 않아요.", "The attachment address is invalid."));
  const response = await requireResponse(await apiFetch(expected, { headers, signal, redirect: "error" }));
  const contentLength = response.headers.get("Content-Length");
  if (response.headers.get("Content-Type")?.split(";", 1)[0].toLowerCase() !== attachment.contentType
    || (contentLength !== null && (!/^\d+$/u.test(contentLength) || Number(contentLength) !== attachment.byteLength)) || !response.body) {
    throw new Error(bi("첨부 응답의 형식을 확인하지 못했어요.", "The attachment response could not be verified."));
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > attachment.byteLength || signal.aborted) throw new Error(bi("첨부 다운로드가 중단됐어요.", "The attachment download was interrupted."));
      chunks.push(new Uint8Array(next.value));
    }
    if (length !== attachment.byteLength) throw new Error(bi("첨부 파일이 완전히 전송되지 않았어요.", "The attachment was not fully transferred."));
    return new Blob(chunks, { type: attachment.contentType });
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
}
