import type { DeveloperManifestResponse } from "./integration-platform-types";
import { escapeCsvCell } from "@/shared/lib/csv";

export function buildDeveloperContractCsv(
  manifest: DeveloperManifestResponse,
  ko: boolean,
): string {
  const header = ko ? ["구분", "식별자", "값"] : ["Section", "Identifier", "Value"];
  const rows: Array<readonly [string, string, string]> = [
    ["schema", "version", manifest.schema],
    ["schema", "providers", String(manifest.providers)],
    ...manifest.scopes.map((s) => ["scope", s, "oauth"] as const),
    ...manifest.events.map((e) => ["event", e, "webhook"] as const),
    ...manifest.actions.map((a) => ["action", a, "mcp-rest"] as const),
    ...Object.entries(manifest.safety).map(([k, v]) => ["safety", k, String(v)] as const),
  ];
  return `\uFEFF${[
    header.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ].join("\r\n")}`;
}
