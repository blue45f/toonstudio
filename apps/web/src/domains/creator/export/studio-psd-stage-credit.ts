import { attributedStageModelsForElement, stageModelCreditLine } from "../contracts/studio-stage-render-credit";
import { isEffectivelyHidden } from "../layer/layers";
import { buildDialogueRubyExportXmp, type DialogueRubyExportMetadataRecord } from "../lettering/studio-dialogue-ruby-export";
import type { PsdExportEl, PsdExportOptions } from "./studio-psd-export";
import { StudioPsdExportError } from "./studio-psd-export-error";
import { findPsdElementNode } from "./studio-psd-node-capture";
import type { StudioExportStageLike } from "../canvas/studio-stage-handle-types";

/** 일반 PSD는 캡처가 끝난 레이어, 보정 합성은 실제 무대에 남은 원본 이미지에서만 출처를 읽는다. */
export function buildPsdLayerXmp(
  elements: readonly PsdExportEl[],
  groups: PsdExportOptions["groups"],
  ruby: readonly DialogueRubyExportMetadataRecord[],
  composite?: { readonly stage: StudioExportStageLike; readonly graphXmp: string },
): string | undefined {
  const lines = new Map<string, string>();
  for (const element of elements) {
    if (element.type !== "image" || element.adjustmentLayer) continue;
    if (!element.bg3dScene && !element.communityAssetCredit) continue;
    if (isEffectivelyHidden(element, groups ?? [])) continue;
    if (composite) {
      const node = findPsdElementNode(composite.stage, element.id);
      if (!node || node.isVisible?.() === false || element.opacity === 0) continue;
    }
    try {
      for (const model of attributedStageModelsForElement(element)) {
        if (!lines.has(model.sha256)) lines.set(model.sha256, stageModelCreditLine(model));
      }
    } catch (cause) {
      throw new StudioPsdExportError("buildFailed", { causeMessage: "3D 모델 원본과 저작자 표시를 확인해 주세요." }, { cause });
    }
  }
  // 장면·사용자 입력·작업 경로는 쓰지 않는다. 작품 전체의 라이선스와 모델별 출처를 구분한다.
  const text = [...lines.values()].join("\n").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const credit = text ? '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">'
    + "<dc:source>" + text + "</dc:source></rdf:Description>" : "";
  if (!ruby.length && !composite) return credit
    ? '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
      + credit + "</rdf:RDF></x:xmpmeta>"
    : undefined;
  const packet = buildDialogueRubyExportXmp(ruby);
  return packet.replace("</rdf:RDF>", () => (composite?.graphXmp ?? "") + credit + "</rdf:RDF>");
}
