import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import "./domains/console/admin-i18n-loader";
import { resolveI18nValue } from "./shared/lib/i18n";

function collectSourceKeys(): Set<string> {
  const srcRoot = fileURLToPath(new URL(".", import.meta.url));
  const used = new Set<string>();
  const keyRe = /\bt\(\s*["'`](admin(?:\.[A-Za-z0-9_]+)+)["'`]\s*\)/gu;

  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === ".git" || name === "__tests__") continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (![".ts", ".tsx"].includes(extname(full)) || /\.(?:test|spec)\.[jt]sx?$/u.test(name)) continue;
      const text = readFileSync(full, "utf8");
      for (const match of text.matchAll(keyRe)) {
        if (match[1]) used.add(match[1]);
      }
    }
  };
  walk(srcRoot);
  return used;
}

describe("admin-web i18n source coverage", () => {
  it("resolves every referenced admin translation key in ko and en", () => {
    const keys = collectSourceKeys();
    expect(keys.size).toBeGreaterThan(20);
    const missing: string[] = [];
    for (const key of keys) {
      if (resolveI18nValue("ko", key) === key) missing.push(`ko:${key}`);
      if (resolveI18nValue("en", key) === key) missing.push(`en:${key}`);
    }
    expect(missing).toEqual([]);
  });
});
