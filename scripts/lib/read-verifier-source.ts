import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

// Source-contract tests inspect both the CLI and the browser scenarios it calls.
const scenarioModules: Record<string, string[]> = {
  "verify-studio-brushes": [
    "catalog", "session", "pixels", "desktop-preset", "desktop-matrix", "persistence",
    "long-preset", "long-matrix", "shape", "durability",
  ],
  "verify-studio-3d-console": ["runtime", "assets", "editor", "babylon", "alignment", "proof-tools"],
  "verify-studio-living-ink-integration": ["receipts", "monitor", "document", "positive"],
  "verify-studio-native-raster-tools": ["session", "performance", "pixels", "evidence", "operations", "scenario"],
};

export function readVerifierSource(entry: string | URL): string {
  const path = typeof entry === "string" ? entry : fileURLToPath(entry);
  const modules = scenarioModules[basename(path, ".mts")] ?? [];
  const paths = modules.map((name) => path.replace(/\.mts$/u, `-${name}.mts`));
  return [...paths, path].map((file) => readFileSync(file, "utf8")).join("\n");
}
