/** CLIP STUDIO PAINT 작품 파일(`.cmc`)과 페이지 파일(`.clip`)을 알아보는 규칙. 파일을 읽지 않으므로 가져오기 코드를 부르기 전에 쓴다. */

export const CLIP_WORK_EXTENSION = ".cmc";
export const CLIP_PAGE_EXTENSION = ".clip";

export const hasClipExtension = ({ name }: Pick<File, "name">, extension: string): boolean => name.toLowerCase().endsWith(extension);

/** 한 작품으로 가져올 파일들. 작품 파일이 있거나 페이지 파일이 둘 이상일 때만이고, 아니면 null이다. */
export function studioClipWorkFiles<TFile extends Pick<File, "name">>(files: readonly TFile[]): readonly TFile[] | null {
  const own = files.filter((file) => hasClipExtension(file, CLIP_WORK_EXTENSION) || hasClipExtension(file, CLIP_PAGE_EXTENSION));
  return own.length > 1 || own.some((file) => hasClipExtension(file, CLIP_WORK_EXTENSION)) ? own : null;
}
