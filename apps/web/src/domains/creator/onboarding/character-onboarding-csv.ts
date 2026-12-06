import {
  isStudioVirtualArtStyleKey,
  type StudioVirtualArtStyleKey,
} from "../virtual-space/studio-virtual-space-art-style";
import { validStudioVirtualSpaceAvatarIndex } from "../virtual-space/studio-virtual-space-entry-preference";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeOnboardingCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseOnboardingAvatarParam(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || !validStudioVirtualSpaceAvatarIndex(parsed)) {
    return null;
  }
  return parsed;
}

export function parseOnboardingArtStyleParam(
  raw: string | null,
  fallback: StudioVirtualArtStyleKey,
): StudioVirtualArtStyleKey {
  if (isStudioVirtualArtStyleKey(raw)) {
    return raw;
  }
  return fallback;
}

export interface BuildCharacterOnboardingProfileCsvInput {
  readonly nickname: string;
  readonly avatarIndex: number;
  readonly artStyle: string;
  readonly confirmed: boolean;
  readonly destination: string;
}

export function buildCharacterOnboardingProfileCsv(
  input: BuildCharacterOnboardingProfileCsvInput,
): string {
  const header = ["항목", "설정값", "확인상태", "이동대상경로"];
  const statusLabel = input.confirmed ? "기존설정있음" : "신규설정";
  const rows = [
    ["작가닉네임", input.nickname || "미입력", statusLabel, input.destination],
    ["아바타번호", input.avatarIndex >= 0 ? String(input.avatarIndex) : "미선택", statusLabel, input.destination],
    ["화풍프리셋", input.artStyle, statusLabel, input.destination],
  ];
  const lines = [header, ...rows].map((cols) => cols.map(escapeOnboardingCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCharacterOnboardingCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
