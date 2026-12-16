import type { IntegrationProviderStatus } from "./integration-platform-types";
import { escapeCsvCell } from "@/shared/lib/csv";

export function buildIntegrationProvidersCsv(
  providers: readonly IntegrationProviderStatus[],
  ko: boolean,
): string {
  const header = ko
    ? ["공급자 ID", "이름", "분류", "상태", "연결 방식", "즉시 실행", "기능"]
    : ["Provider ID", "Name", "Category", "Status", "Connection Mode", "Executable", "Capabilities"];
  const rows = providers.map((p) =>
    [
      p.id,
      p.name,
      p.category,
      p.status,
      p.connectionMode,
      p.executable ? "true" : "false",
      p.capabilities.join(" / "),
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}
