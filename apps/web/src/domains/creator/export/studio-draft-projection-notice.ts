/** 밑그림만 빼고 공개할 수 없을 때, 어느 페이지의 어느 레이어를 어떻게 고치면 되는지 알린다. */
import { pageDisplayName } from "../studio-page-meta";
import { elementLabel } from "../workspace/element-label";

import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioPublicDraftProjectionError } from "@toonstudio/contracts/studio-public-draft-projection";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const say = (ko: string, en: string) => translateBilingualPair("studio.draftExport", ko, en);

/** 까닭을 화면 언어로 적은 같은 이름의 오류. 고칠 레이어를 찾지 못하면 받은 오류를 그대로 준다. */
export function studioDraftProjectionNotice(
  error: StudioPublicDraftProjectionError, pages: readonly PageState[], masterElements: readonly El[],
): Error {
  const holds = ({ elements }: { readonly elements: readonly El[] }) => elements.some(({ id }) => id === error.elementId);
  const index = pages.findIndex(holds);
  const element = (index < 0 ? masterElements : pages[index]!.elements).find(({ id }) => id === error.elementId);
  if (error.issue === "invalid" || !element) return error;
  const text = error.issue === "clipped"
    ? say(
        "밑그림만 안전하게 분리할 수 없어요. {page}의 «{layer}» 레이어가 밑그림에 클리핑되거나 밑그림과 섞여 있어요. 그 레이어의 역할도 밑그림으로 정하거나 클리핑을 푼 뒤 다시 저장해 주세요.",
        "The drafts can't be separated safely. The layer “{layer}” on {page} is clipped to or blended with a draft. Give that layer a draft role too, or turn off its clipping, then save again.",
      )
    : say(
        "밑그림만 안전하게 분리할 수 없어요. {page}의 밑그림 «{layer}»를 3D 장면이나 말풍선 꼬리 같은 다른 것이 가리키고 있어요. 그 연결을 풀거나 밑그림 역할을 없앤 뒤 다시 저장해 주세요.",
        "The drafts can't be separated safely. Something else, such as a 3D scene or a balloon tail, points to the draft “{layer}” on {page}. Remove that link or the draft role, then save again.",
      );
  return Object.assign(new Error(formatI18nTemplate(text, {
    page: index < 0 ? say("전체 페이지 공통 요소", "the shared page elements") : pageDisplayName(pages[index], index),
    layer: elementLabel(element),
  })), { name: error.name });
}
