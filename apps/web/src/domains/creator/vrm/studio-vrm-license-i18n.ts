/** 업로드한 모델 카드와 포즈 공유에 보이는 이용 조건의 ko/en 사전. 한국어 정본은 `STUDIO_VRM_LICENSE_TEXTS`다. */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";
import { STUDIO_VRM_LICENSE_TEXTS, studioVrmLicenseTextId } from "./studio-vrm-license-product-gate";

export const { useText: useStudioVrmLicenseText, textNow: licenseTextNow } = defineStudioVrmTexts("studio.vrmLicense.", STUDIO_VRM_LICENSE_TEXTS, {
  "commercial.allow": "Commercial use allowed",
  "commercial.disallow": "Commercial use prohibited",
  "commercial.personal-nonprofit": "Personal nonprofit use only",
  "commercial.personal-profit": "Personal for-profit use allowed",
  "commercial.corporation": "Commercial use by corporations allowed",
  "commercial.unknown": "Commercial use not confirmed",
  "modification.prohibited": "Modifying the model prohibited",
  "modification.allow-modification": "Modification allowed · Redistributing modified copies prohibited",
  "modification.allow-modification-redistribution": "Modification and redistributing modified copies allowed",
  "modification.unknown": "Permission to modify not confirmed",
  "redistribution.allow": "Redistributing the original file allowed",
  "redistribution.disallow": "Redistributing the original file prohibited",
  "redistribution.unknown": "Permission to redistribute not confirmed",
  "credit.required": "Credit required",
  "credit.unnecessary": "Credit optional",
  "credit.unknown": "Credit terms not confirmed",
  "badge.unknown": "Rights not confirmed",
  "badge.invalid": "Problem with the terms",
  "badge.verified": "Terms of use confirmed",
  "badge.restricted": "Redistribution restricted",
  localOnly: "Only a local preview is available. Exporting, redistributing, and sharing are blocked.",
  "terms.vrm1": "VRM 1.0 terms of use",
  "terms.vrm0": "VRM 0.x terms of use",
  noReceipt: "There is no saved record of the terms of use.",
  unverified: "The terms of use of this VRM could not be confirmed.",
  storedTooLarge: "The saved record of the VRM terms of use is larger than allowed.",
  storedDamaged: "The saved record of the VRM terms of use is damaged.",
  storedMismatch: "The format or content hash of the saved record of the VRM terms of use does not match.",
  storedInvalid: "The source of the saved VRM terms of use is not valid.",
  "share.checkUnverified": "The sharing check could not start because the terms of use of this VRM could not be confirmed.",
  "share.avatarScopeUnknown": "Sharing the pose was blocked because it is not clear who may use this VRM as an avatar.",
  "share.creditTooLong": "The required author and license credit does not fit in the 160 characters of the sharing details.",
  "share.useContextInvalid": "The record of the intended use for sharing the pose is damaged or in an unsupported format.",
  "share.useContextMissing": "Sharing the pose was blocked because who you are and how the content will be used were not confirmed.",
  "share.unverified": "Sharing the pose was blocked because the terms of use of this VRM could not be confirmed.",
  "share.creditUnavailable": "The required author and license credit could not be made for sharing the pose.",
  "share.creditMismatch": "The exact credit text of the current VRM does not match what you confirmed.",
  "share.notAllowed": "The terms of this VRM on commercial publishing or exporting derivatives do not allow sharing the pose.",
  "share.licenseUnsupported": "The license of this VRM cannot be shown accurately as one of the licenses of the pose market.",
});

/** 이용 조건을 살피는 모듈이 낸 한국어 정본을 지금 언어로 읽는다. 모르는 문장은 그대로 돌려준다. */
export function studioVrmLicenseMessageNow(message: string): string {
  const id = studioVrmLicenseTextId(message);
  return id ? licenseTextNow(id) : message;
}
