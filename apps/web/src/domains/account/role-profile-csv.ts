import type { CreatorRoleProfile } from "@/shared/lib/creator-role-contract";
import { escapeCsvCell } from "@/shared/lib/csv";

export function buildRoleProfileCsv(
  profile: CreatorRoleProfile,
  isKo: boolean,
): string {
  const header = isKo ? ["항목", "설정값"] : ["Field", "Value"];
  const rows: Array<readonly [string, string]> = [
    ["primaryRole", profile.primaryRole ?? ""],
    ["secondaryRoles", profile.secondaryRoles.join(" / ")],
    ["specialties", profile.specialties.join(" / ")],
    ["experienceLevel", profile.experienceLevel ?? ""],
    ["collaborationStatus", profile.collaborationStatus ?? ""],
  ];
  return `\uFEFF${[
    header.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ].join("\r\n")}`;
}
