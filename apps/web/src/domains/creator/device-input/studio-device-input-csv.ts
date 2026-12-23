import type { StudioDeviceInputSettings } from "./studio-device-input-settings";

function csvCell(value: string): string {
  // Spreadsheet formula injection can originate in browser-supplied device names.
  const safe = /^\s*[=+@-]|^[\r\n\t]/u.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/gu, '""')}"`;
}

export function buildStudioDeviceInputCsv(settings: StudioDeviceInputSettings, capabilities: Readonly<Record<string, string>>): string {
  const rows = [["category", "input", "value"],
    ...Object.entries(settings.buttons).map(([input, value]) => ["button", input, value ?? ""]),
    ...Object.entries(settings.turns).map(([input, value]) => ["turn", input, value ?? ""]),
    ...Object.entries(capabilities).map(([input, value]) => ["capability", input, value]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function downloadStudioDeviceInputCsv(csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "toonstudio-device-input.csv";
  document.body.appendChild(link);
  try { link.click(); } finally { link.remove(); globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
