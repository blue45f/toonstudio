import type { BrowserHardwareCapabilityReport } from "./browser-hardware-capability-probe";
import type { DeviceFocusGroup } from "./multi-device-guide-catalog";
import {
  PERIPHERAL_ACTION_META_MAP,
  type PeripheralActionMap,
  type PeripheralControlSlotId,
  type PeripheralPresetId,
} from "./peripheral-bus-adapters";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeMultiDeviceCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePeripheralPresetParam(raw: string | null): PeripheralPresetId {
  if (raw === "coloring-background" || raw === "one-hand-accessibility") {
    return raw;
  }
  return "webtoon-inking";
}

export function parseDeviceFocusGroupParam(raw: string | null): DeviceFocusGroup {
  if (raw === "draw" || raw === "mobile" || raw === "vrm") {
    return raw;
  }
  return "all";
}

export function readMultiDeviceUrlState(search: string): {
  readonly preset: PeripheralPresetId;
  readonly focus: DeviceFocusGroup;
} {
  const params = new URLSearchParams(search);
  return {
    preset: parsePeripheralPresetParam(params.get("preset")),
    focus: parseDeviceFocusGroupParam(params.get("focus")),
  };
}

export function syncMultiDeviceUrlState(next: {
  readonly preset: PeripheralPresetId;
  readonly focus: DeviceFocusGroup;
}): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  if (next.preset === "webtoon-inking") params.delete("preset");
  else params.set("preset", next.preset);
  if (next.focus === "all") params.delete("focus");
  else params.set("focus", next.focus);
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
  return `${window.location.origin}${nextUrl}`;
}

export function buildMultiDeviceGuideCsv(
  report: BrowserHardwareCapabilityReport,
  activePresetId: PeripheralPresetId,
  bindings: PeripheralActionMap,
): string {
  const header = ["구분", "항목ID", "이름또는슬롯", "상태또는매핑동작", "브라우저요약"];
  const capRows = report.capabilityList.map((cap) => [
    "브라우저호환",
    cap.id,
    cap.labelKo,
    cap.badgeTextKo,
    report.browserLabelKo,
  ]);
  const slotEntries = Object.entries(bindings) as [
    PeripheralControlSlotId,
    PeripheralActionMap[PeripheralControlSlotId],
  ][];
  const bindingRows = slotEntries.map(([slotId, actionId]) => [
    "단축키매핑",
    slotId,
    activePresetId,
    PERIPHERAL_ACTION_META_MAP[actionId]?.labelKo ?? actionId,
    report.browserLabelKo,
  ]);
  const lines = [header, ...capRows, ...bindingRows].map((cols) =>
    cols.map(escapeMultiDeviceCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadMultiDeviceCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
