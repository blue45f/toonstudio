import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { oklchContrast, parseOklch } from "@/shared/components/manuscript/core/print-contrast";
import { PRINT_INFINITE_ALLOWLIST, PRINT_MOTION_KEYFRAMES, PRINT_MOTION_VERBS } from "@/shared/components/manuscript/core/print-motion-tokens";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, "../..");
const TOKENS = path.join(HERE, "print-tokens.css");
/** 원고 재료를 쓰는 곳 — 핵, 404 그림, /design 견본. */
const PRINT_DIRS = [
  "shared/components/manuscript",
  "shared/components/feedback/missing-panel",
  "domains/legal/design-print",
].map((dir) => path.join(SRC, dir));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name: string) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = PRINT_DIRS.flatMap(walk).filter((file) => !/\.test\.[jt]sx?$/u.test(file));
const cssFiles = [TOKENS, ...files.filter((file) => file.endsWith(".css"))];
const tsxFiles = files.filter((file) => /\.tsx?$/u.test(file));
const read = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
const rel = (file: string) => path.relative(SRC, file);

function keyframeBlocks(css: string): { name: string; body: string }[] {
  const blocks: { name: string; body: string }[] = [];
  const pattern = /@keyframes\s+([\w-]+)\s*\{/gu;
  for (let match = pattern.exec(css); match; match = pattern.exec(css)) {
    let depth = 1;
    let index = pattern.lastIndex;
    while (depth > 0 && index < css.length) {
      if (css[index] === "{") depth += 1;
      if (css[index] === "}") depth -= 1;
      index += 1;
    }
    blocks.push({ name: match[1]!, body: css.slice(pattern.lastIndex, index - 1) });
  }
  return blocks;
}

const tokenValue = (name: string) => {
  const match = new RegExp(`${name}:\\s*([^;]+);`, "u").exec(readFileSync(TOKENS, "utf8"));
  return match?.[1]?.trim() ?? "";
};

describe("인쇄 원고 토큰 계약", () => {
  it("토큰 파일은 :root 하나와 곡선 셋뿐이고 속성 선택자 규칙이 없다", () => {
    const css = read(TOKENS);
    expect(css.match(/:root\s*\{/gu)).toHaveLength(1);
    expect(css).not.toMatch(/\[[^\]]+\]\s*\{/u);
    for (const ease of ["--print-ease-pen", "--print-ease-pop", "--print-ease-exit"]) expect(css).toContain(`${ease}:`);
  });

  it("원시 oklch 는 토큰 파일에만 있고, 보라 휴(270~320)는 없다", () => {
    const raw = /oklch\(\s*[\d.]+/u;
    expect(files.filter((file) => raw.test(read(file))).map(rel)).toEqual([]);
    const hues = [...read(TOKENS).matchAll(/oklch\([^)]*\)/gu)].map((match) => parseOklch(match[0])!);
    expect(hues.length).toBeGreaterThanOrEqual(9);
    expect(hues.filter((value) => value.c > 0.02 && value.h >= 270 && value.h <= 320)).toEqual([]);
  });

  it("판×종이 대비표: 먹은 글자에 넉넉하고, 판·밑그림은 4.5:1 미만이라 면에만 쓴다(주석의 숫자와 같다)", () => {
    const paper = tokenValue("--print-paper");
    const table = Object.fromEntries(
      ["ink", "sketch", "plate-vermilion", "plate-teal", "plate-amber", "plate-blue", "plate-green"]
        .map((name) => [name, oklchContrast(tokenValue(`--print-${name}`), paper)!]),
    );
    expect(table.ink).toBeGreaterThan(15);
    for (const [name, ratio] of Object.entries(table)) if (name !== "ink") expect(ratio, name).toBeLessThan(4.5);
    // 토큰 파일 주석에 적은 대비가 실제 값과 맞아야 한다(문서가 거짓말하지 않게).
    const doc = readFileSync(TOKENS, "utf8");
    const documented = { "plate-blue": "파랑", "plate-vermilion": "주홍", "plate-teal": "청록", "plate-green": "초록", sketch: "밑그림", "plate-amber": "호박" } as const;
    for (const [name, word] of Object.entries(documented)) {
      const written = Number(new RegExp(`${word} ([\\d.]+)`, "u").exec(doc)?.[1]);
      expect(Math.abs(written - table[name]!), `${word} ${written} vs ${table[name]}`).toBeLessThan(0.02);
    }
  });

  it("판·밑그림 색은 면 속성에만 쓴다(선·글자·테두리 0)", () => {
    const linePropsCss = /(?:^|[;{\s])(color|stroke|border(?:-[a-z]+)*-color|border(?:-[a-z]+)?|outline(?:-color)?|text-decoration(?:-color)?|-webkit-text-stroke(?:-color)?)\s*:[^;}]*var\(--print-(?:plate|sketch)/gmu;
    const linePropsTsx = /\b(stroke|color|outlineColor|borderColor|textDecorationColor)\s*[=:]\s*\{?\s*["'`][^"'`]*var\(--print-(?:plate|sketch)/gu;
    const hits = [
      ...cssFiles.flatMap((file) => [...read(file).matchAll(linePropsCss)].map((match) => `${rel(file)}: ${match[1]}`)),
      ...tsxFiles.flatMap((file) => [...read(file).matchAll(linePropsTsx)].map((match) => `${rel(file)}: ${match[1]}`)),
    ];
    expect(hits).toEqual([]);
  });

  it("원고 동작과 상태 알림의 키프레임은 등록된 이름과 속성만 쓴다", () => {
    expect(PRINT_MOTION_VERBS).toHaveLength(14);
    const blocks = cssFiles.flatMap((file) => keyframeBlocks(read(file)));
    const stateKeyframes = ["ms-burst-line", "ms-burst-stamp", "ms-burst-fade", "ms-toast-in", "ms-toast-out"];
    expect(blocks.map((block) => block.name).sort()).toEqual([...PRINT_MOTION_KEYFRAMES, ...stateKeyframes].sort());
    const allowed = new Set(["transform", "opacity", "stroke-dashoffset", "r", "clip-path", "scale", "translate", "rotate"]);
    const used = blocks.flatMap((block) => [...block.body.matchAll(/([a-z-]+)\s*:/gu)].map((match) => match[1]!));
    expect([...new Set(used)].filter((property) => !allowed.has(property))).toEqual([]);
  });

  it("끝없는 반복 0(허용 예외 이름 밖), transition: all 0, pulse·ping·bounce 이름 0", () => {
    const infinite = cssFiles.flatMap((file) => [...read(file).matchAll(/animation[^;]*\binfinite\b[^;]*/gu)].map((match) => match[0]))
      .filter((declaration) => !PRINT_INFINITE_ALLOWLIST.some((name) => declaration.includes(name)));
    expect(infinite).toEqual([]);
    expect(files.filter((file) => /transition(?:-property)?\s*:\s*all\b/u.test(read(file))).map(rel)).toEqual([]);
    expect(files.filter((file) => /\b(?:pulse|ping|bounce)\b/u.test(read(file))).map(rel)).toEqual([]);
  });

  it("모션 감소 블록이 움직임과 전환을 끈다", () => {
    const motion = read(path.join(SRC, "shared/components/manuscript/core/print-motion.css"));
    const block = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/u.exec(motion)?.[1] ?? "";
    expect(block).toMatch(/animation:\s*none\s*!important/u);
    expect(block).toMatch(/transition:\s*none\s*!important/u);
    // 움직임은 재생 중일 때만 붙는다 — 기본 스타일(끝 그림)에는 animation 이 없다.
    const playing = motion.split("\n").filter((line: string) => /^\s*animation\s*:/u.test(line));
    expect(playing.length).toBeGreaterThan(0);
    for (const rule of motion.match(/[^{}]+\{[^{}]*animation:[^{}]*\}/gu) ?? []) {
      if (/@keyframes|prefers-reduced-motion|data-studio-editor/u.test(rule)) continue;
      expect(rule, rule.trim().slice(0, 80)).toMatch(/data-pm-state="playing"|^\s*\.pm-host\s*,|^\s*\.pm-host \*/u);
    }
  });
});
