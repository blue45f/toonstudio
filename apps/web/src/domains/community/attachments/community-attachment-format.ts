/** 업로드 작성기와 게시물 목록에서 동일한 파일 크기 단위를 사용한다. */
export function communityAttachmentSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MiB` : `${Math.max(1, Math.ceil(bytes / 1024))} KiB`;
}
