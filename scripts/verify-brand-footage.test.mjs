import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { inspectMp4, isWebp } from "./footage/lib/mp4-boxes.mjs";
import { verifyBrandFootage, verifyFootageScene } from "./verify-brand-footage.mjs";

function box(type, ...parts) {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}

function mvhd(seconds) {
  const body = Buffer.alloc(100);
  body.writeUInt32BE(1000, 12);
  body.writeUInt32BE(Math.round(seconds * 1000), 16);
  return box("mvhd", body);
}

function trak(handler) {
  const hdlr = Buffer.alloc(24);
  hdlr.write(handler, 8, "latin1");
  return box("trak", box("mdia", box("hdlr", hdlr)));
}

function mp4({ seconds = 4.5, faststart = true, sound = false } = {}) {
  const ftyp = box("ftyp", Buffer.from("isom\0\0\x02\0isomiso2avc1mp41", "latin1"));
  const moov = box("moov", mvhd(seconds), trak("vide"), ...(sound ? [trak("soun")] : []));
  const mdat = box("mdat", Buffer.alloc(32));
  return faststart ? Buffer.concat([ftyp, moov, mdat]) : Buffer.concat([ftyp, mdat, moov]);
}

const webp = () => Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 "), Buffer.alloc(8)]);

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function makeScene(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), "footage-verify-"));
  roots.push(root);
  const sceneDir = join(root, "brand", "footage", "scene-a");
  mkdirSync(sceneDir, { recursive: true });
  const files = [];
  const variants = {};
  for (const name of ["ink-ko", "ink-en", "paper-ko", "paper-en"]) {
    const entry = {};
    for (const width of ["d", "m"]) {
      const video = `brand/footage/scene-a/scene-a-${name}-${width}-720.mp4`;
      const poster = `brand/footage/scene-a/scene-a-${name}-${width}.poster.webp`;
      const videoBytes = overrides[`${name}-${width}`] ?? mp4();
      for (const [path, bytes] of [[video, videoBytes], [poster, webp()]]) {
        writeFileSync(join(root, path), bytes);
        files.push({ path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
      }
      entry[width] = { src720: `/${video}`, poster: `/${poster}` };
    }
    variants[name] = entry;
  }
  writeFileSync(join(sceneDir, "manifest.json"), JSON.stringify({ id: "scene-a", footageKind: "product-screen-capture", variants, files }));
  return { root, sceneDir };
}

describe("MP4·WebP 머리 읽기", () => {
  it("moov 위치·소리 트랙·길이를 읽는다", () => {
    expect(inspectMp4(mp4())).toMatchObject({ brand: "isom", moovBeforeMdat: true, handlers: ["vide"] });
    expect(inspectMp4(mp4()).durationSec).toBeCloseTo(4.5, 3);
    expect(inspectMp4(mp4({ faststart: false })).moovBeforeMdat).toBe(false);
    expect(inspectMp4(mp4({ sound: true })).handlers).toEqual(["vide", "soun"]);
    expect(isWebp(webp())).toBe(true);
    expect(isWebp(Buffer.from("not an image"))).toBe(false);
  });
});

describe("verify-brand-footage", () => {
  it("네 판 d·m 이 다 있고 규칙을 지키면 통과", () => {
    const { root, sceneDir } = makeScene();
    expect(verifyFootageScene(root, sceneDir)).toEqual([]);
  });

  it("faststart 아님·소리 트랙·길이 밖·해시 불일치를 잡는다", () => {
    const { root, sceneDir } = makeScene({
      "ink-ko-d": mp4({ faststart: false }),
      "ink-en-d": mp4({ sound: true }),
      "paper-ko-m": mp4({ seconds: 9 }),
    });
    writeFileSync(join(root, "brand/footage/scene-a/scene-a-paper-en-d.poster.webp"), Buffer.concat([webp(), Buffer.from("x")]));
    const problems = verifyFootageScene(root, sceneDir).join("\n");
    expect(problems).toMatch(/moov 가 mdat 뒤/u);
    expect(problems).toMatch(/소리 트랙 있음/u);
    expect(problems).toMatch(/길이 9초/u);
    expect(problems).toMatch(/바이트 불일치/u);
    expect(problems).toMatch(/sha256 불일치/u);
  });

  it("판이 빠지면 잡는다", () => {
    const { root, sceneDir } = makeScene();
    const manifest = { id: "scene-a", footageKind: "product-screen-capture", variants: {}, files: [] };
    writeFileSync(join(sceneDir, "manifest.json"), JSON.stringify(manifest));
    expect(verifyFootageScene(root, sceneDir).filter((line) => line.includes("판 없음"))).toHaveLength(8);
  });

  it("저장소의 실제 녹화가 통과한다", () => {
    const publicRoot = join(process.cwd(), "apps/web/public");
    if (!existsSync(join(publicRoot, "brand/footage"))) throw new Error("apps/web/public/brand/footage 가 없습니다.");
    const result = verifyBrandFootage(publicRoot);
    expect(result.problems).toEqual([]);
    expect(result.scenes).toBeGreaterThan(0);
  });
});
