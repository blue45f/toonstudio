import type { CreatorRoleProfile } from "@/shared/lib/creator-role-contract";

function escapeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildAccountProfileSnapshotCsv(input: {
  readonly userId: string;
  readonly name: string;
  readonly bio: string;
  readonly roleProfile: CreatorRoleProfile;
}): string {
  const header = ["항목", "값"];
  const rows: Array<readonly [string, string]> = [
    ["user_id", input.userId],
    ["public_url", `/u/${encodeURIComponent(input.userId)}`],
    ["name", input.name],
    ["bio", input.bio],
    ["primary_role", input.roleProfile.primaryRole ?? ""],
    ["secondary_roles", input.roleProfile.secondaryRoles.join(" / ")],
    ["specialties", input.roleProfile.specialties.join(" / ")],
    ["collaboration_status", input.roleProfile.collaborationStatus ?? ""],
  ];
  return `\uFEFF${[
    header.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ].join("\r\n")}`;
}
