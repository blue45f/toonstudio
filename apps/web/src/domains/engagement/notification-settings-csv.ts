import {
  NOTIFICATION_CATEGORY_META,
  NOTIFICATION_CATEGORY_ORDER,
} from "./notification-categories";

import type { EngagementNotificationCategory } from "./engagement-model";

function escapeCsvCell(value: string | boolean): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildNotificationSettingsCsv(
  categorySettings: Readonly<Partial<Record<EngagementNotificationCategory, boolean>>>,
): string {
  const header = ["카테고리 키", "이름", "설명", "수신 상태"];
  const rows = NOTIFICATION_CATEGORY_ORDER.map((category) => {
    const meta = NOTIFICATION_CATEGORY_META[category];
    const enabled = categorySettings[category] !== false;
    return [category, meta.label, meta.description, enabled ? "켜짐" : "꺼짐"]
      .map(escapeCsvCell)
      .join(",");
  });
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}
