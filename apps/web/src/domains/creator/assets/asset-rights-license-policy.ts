/**
 * 소재 권리 명세(Rights BOM)의 라이선스 스키마·표준 정책·정규화 규칙.
 * `toonstudio-standard`와 레거시 `toonspectrum-standard`를 동일한 ToonStudio 표준 사용권으로
 * 처리해 재배포 금지(`redistribution: "prohibited"`)와 상업 작품 사용 허용(`commercialUse: "allowed"`)을
 * manifest·projection 경계 전체에서 일관되게 강제한다.
 */
import { z } from "zod";

import {
  creatorAssetLicenseOf,
  isCreatorAssetLicenseId,
  type CreatorAssetLicenseId,
} from "@/shared/lib/creator-asset-contract";

export const STUDIO_ASSET_RIGHTS_PERMISSIONS = [
  "allowed",
  "prohibited",
  "unknown",
] as const;
export type StudioAssetRightsPermission =
  (typeof STUDIO_ASSET_RIGHTS_PERMISSIONS)[number];

export type StudioAssetRightsAttributionRequirement =
  | "required"
  | "not-required"
  | "unknown";

export type StudioAssetRightsLicenseId =
  | CreatorAssetLicenseId
  | "toonstudio-standard"
  | "creator-owned"
  | "custom"
  | "unknown";

export interface KnownLicensePolicy {
  readonly attribution: StudioAssetRightsAttributionRequirement;
  readonly commercialUse: StudioAssetRightsPermission;
  readonly aiTraining: StudioAssetRightsPermission;
  readonly redistribution: StudioAssetRightsPermission;
}

export const PermissionSchema = z.enum(STUDIO_ASSET_RIGHTS_PERMISSIONS);
export const AttributionRequirementSchema = z.enum([
  "required",
  "not-required",
  "unknown",
]);
export const LicenseIdSchema = z.enum([
  "toonstudio-standard",
  "toonspectrum-standard",
  "cc0-1.0",
  "cc-by-4.0",
  "cc-by-nc-4.0",
  "creator-owned",
  "custom",
  "unknown",
]);

const EXTRA_LICENSE_IDS = new Set<string>([
  "toonstudio-standard",
  "creator-owned",
  "custom",
  "unknown",
]);

/** `toonstudio-standard`와 기존 `toonspectrum-standard`를 모두 표준 사용권으로 판별한다. */
export function isToonStudioStandardLicenseId(
  id: unknown,
): id is "toonstudio-standard" | "toonspectrum-standard" {
  return id === "toonstudio-standard" || id === "toonspectrum-standard";
}

export function knownLicensePolicy(
  licenseId: StudioAssetRightsLicenseId,
): KnownLicensePolicy | null {
  if (isToonStudioStandardLicenseId(licenseId)) {
    return {
      attribution: "not-required",
      commercialUse: "allowed",
      aiTraining: "unknown",
      redistribution: "prohibited",
    };
  }
  if (isCreatorAssetLicenseId(licenseId)) {
    const license = creatorAssetLicenseOf(licenseId);
    return {
      attribution: license.attributionRequired ? "required" : "not-required",
      commercialUse: license.commercialUse ? "allowed" : "prohibited",
      aiTraining: "unknown",
      redistribution: isToonStudioStandardLicenseId(license.id) ? "prohibited" : "allowed",
    };
  }
  if (licenseId === "creator-owned") {
    return {
      attribution: "not-required",
      commercialUse: "allowed",
      aiTraining: "unknown",
      redistribution: "unknown",
    };
  }
  return null;
}

export function normalizeLicenseId(
  value: unknown,
  safeText: (raw: unknown, maxCodePoints: number) => string | null,
  labelCodePoints: number,
): {
  id: StudioAssetRightsLicenseId;
  declaredId: string | null;
} {
  if (isToonStudioStandardLicenseId(value) || isCreatorAssetLicenseId(value)) {
    return { id: value, declaredId: value };
  }
  if (typeof value === "string" && EXTRA_LICENSE_IDS.has(value)) {
    const id = value as StudioAssetRightsLicenseId;
    return { id, declaredId: id === "unknown" ? null : id };
  }
  const declaredId = safeText(value, labelCodePoints);
  return { id: "unknown", declaredId };
}

export function resolveLicenseLabelAndUrl(
  licenseId: StudioAssetRightsLicenseId,
  declaredId: string | null,
  customLabel: string | null,
  customUrl: string | null,
): { readonly label: string; readonly url: string | null } {
  const known = isCreatorAssetLicenseId(licenseId)
    ? creatorAssetLicenseOf(licenseId)
    : isToonStudioStandardLicenseId(licenseId)
      ? creatorAssetLicenseOf("toonstudio-standard")
      : null;
  const label = known?.shortLabel
    ?? (licenseId === "creator-owned"
      ? "창작자 소유"
      : customLabel ?? (declaredId ?? ""));
  return {
    label,
    url: known?.url ?? customUrl,
  };
}
