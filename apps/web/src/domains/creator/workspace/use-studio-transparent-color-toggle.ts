import { setStudioTransparentColorActive, useStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import "./studio-transparent-color-i18n";

import { useT } from "@/shared/lib/i18n";

/** 투명색으로 칠하기 단추들이 함께 쓰는 이름·안내·상태. 놓이는 줄마다 생김새만 다르다. */
export function useStudioTransparentColorToggle() {
  const t = useT();
  const active = useStudioTransparentColorActive();
  return {
    active,
    label: t("studio.transparentColor.label", "투명색으로 칠하기"),
    description: t(
      "studio.transparentColor.hint",
      "지금 브러시의 모양·질감·필압 그대로 지워요. 다시 누르거나 색을 고르면 원래 색으로 돌아와요.",
    ),
    toggle: () => setStudioTransparentColorActive(!active),
  };
}
