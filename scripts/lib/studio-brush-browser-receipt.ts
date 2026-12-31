import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** CI runs publish their evidence without changing the committed source snapshot. */
export function writeStudioBrushBrowserReceipt(input: {
  readonly receipt: unknown;
  readonly checkedInPath: string;
  readonly evidenceDirectory: string;
  readonly ci: boolean;
}): string {
  const output = resolve(input.ci
    ? join(input.evidenceDirectory, "studio-brush-browser.json") : input.checkedInPath);
  if (input.ci && output === resolve(input.checkedInPath)) {
    throw new Error("CI brush evidence must not overwrite the checked-in receipt.");
  }
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(input.receipt, null, 2)}\n`);
  return output;
}
