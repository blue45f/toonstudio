import { createHash } from "node:crypto";

import { BadRequestException } from "@nestjs/common";
import {
  CommunityAttachmentFileSchema,
  type CreateCommunityAttachmentIntent,
} from "@toonstudio/contracts/community-attachments";

import { validateCommunityMp4, validateCommunityWebm } from "./community-attachment-video";

export interface CommunityUploadFile {
  readonly buffer: Buffer;
  readonly mimetype: string;
  readonly originalname: string;
  readonly size: number;
}

function validatePdf(bytes: Buffer): void {
  const text = bytes.toString("latin1");
  const names = text.replace(/#([0-9a-f]{2})/giu, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  const trailer = /startxref\s+(\d+)\s+%%EOF\s*$/u.exec(text);
  const offset = trailer ? Number(trailer[1]) : -1;
  // 압축 객체 사전, 스크립트·자동 실행·내장 파일은 현재 지원 범위에 포함하지 않는다.
  if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/u.test(text) || !trailer || offset < 8 || offset >= bytes.length
    || !/\/Type\s*\/Catalog\b/u.test(names) || !/\/Type\s*\/Pages\b/u.test(names)
    || /\/(?:JavaScript|JS|OpenAction|AA|Launch|EmbeddedFile|EmbeddedFiles|RichMedia|XFA|Encrypt|ObjStm)\b/u.test(names)) {
    throw new BadRequestException({ code: "community_attachment_pdf_unsupported" });
  }
}

export function prepareCommunityAttachmentFile(
  input: Pick<CreateCommunityAttachmentIntent, "fileName" | "contentType" | "byteLength">,
  file: CommunityUploadFile | undefined,
) {
  const parsed = CommunityAttachmentFileSchema.safeParse(input);
  if (!parsed.success || !file || !Buffer.isBuffer(file.buffer) || file.size !== file.buffer.length
    || file.size !== parsed.data.byteLength || file.mimetype !== parsed.data.contentType) {
    throw new BadRequestException({ code: "community_attachment_file_mismatch" });
  }
  // multipart 파일명은 플랫폼별 문자 인코딩이 달라 저장 이름으로 사용하지 않는다.
  const bytes = Buffer.from(file.buffer);
  switch (parsed.data.contentType) {
    case "application/pdf": validatePdf(bytes); break;
    case "video/mp4": validateCommunityMp4(bytes); break;
    case "video/webm": validateCommunityWebm(bytes); break;
    case "text/plain": case "text/markdown": {
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { throw new BadRequestException({ code: "community_attachment_text_not_utf8" }); }
      if ([...text].some((character) => {
        const code = character.charCodeAt(0);
        return (code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159);
      })) throw new BadRequestException({ code: "community_attachment_text_binary" });
      break;
    }
  }
  return { ...parsed.data, bytes, digest: createHash("sha256").update(bytes).digest("hex") };
}
