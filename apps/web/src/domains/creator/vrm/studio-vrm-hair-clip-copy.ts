import { getStudioVrmHairClip } from "./studio-vrm-hair-clips";
import { formatJosaTemplate } from "@/shared/lib/resolve-josa";

/** 이름과 설명만 현지화한다. 선택·미리보기·저장은 원본 항목과 식별자를 그대로 쓴다. */
export function studioVrmHairClipCopy(id: string, bt: (ko: string, en: string) => string) {
  const clip = getStudioVrmHairClip(id);
  if (!clip) return undefined;
  const label = bt(clip.label, clip.labelEn);
  return {
    label,
    hint: bt(clip.hint, clip.hintEn),
    colorLabel: bt(clip.colorLabel, clip.colorLabelEn),
    // 같은 장식을 여러 개 쓸 때 붙는 번호는 번역 키에 넣지 않는다.
    action: (ko: string, en: string, name = label) => formatJosaTemplate(bt(ko, en), /\{(clip)\}/gu, () => name),
  };
}
