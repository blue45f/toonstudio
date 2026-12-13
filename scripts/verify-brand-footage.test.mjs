// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { render } from "@testing-library/react";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { WebtoonWorkflowPage } from "../apps/web/src/domains/legal/WebtoonWorkflowPage.tsx";
import { workflowStageClip } from "../apps/web/src/domains/marketing/public/workflow-stages.ts";
import { FOOTAGE_VARIANT_KEYS } from "../apps/web/src/shared/components/manuscript/footage/footage-types.ts";
import { inspectMp4, isWebp } from "./footage/lib/mp4-boxes.mjs";
import { verifyBrandFootage, verifyFootageScene } from "./verify-brand-footage.mjs";

const publicRoot = join(dirname(fileURLToPath(import.meta.url)), "../apps/web/public");
const footageRoot = join(publicRoot, "brand/footage");
const clipModules = import.meta.glob("../apps/web/src/shared/components/manuscript/footage/clips/*.generated.ts", { eager: true });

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

  it("녹화 폴더 전체를 검사하고 파일 누락과 빈 폴더를 거부한다", () => {
    const { root, sceneDir } = makeScene();
    expect(verifyBrandFootage(root)).toEqual({ scenes: 1, problems: [] });
    rmSync(join(sceneDir, "scene-a-ink-ko-m-720.mp4"));
    expect(verifyBrandFootage(root).problems).toEqual(["scene-a: 파일 없음 brand/footage/scene-a/scene-a-ink-ko-m-720.mp4"]);
    rmSync(sceneDir, { recursive: true });
    expect(verifyBrandFootage(root)).toEqual({ scenes: 0, problems: ["녹화 장면이 하나도 없음"] });
    rmSync(dirname(sceneDir), { recursive: true });
    expect(verifyBrandFootage(root)).toEqual({ scenes: 0, problems: [dirname(sceneDir) + " 없음"] });
  });

  it("실제 녹화와 장면 모듈은 함께 생성되고 네 판의 영상·포스터가 매니페스트와 일치한다", () => {
    // 촬영·인코딩은 선택 작업이다. 한쪽만 남은 작업본이나 빈 녹화 폴더는 허용하지 않는다.
    const modules = Object.entries(clipModules);
    const result = verifyBrandFootage(publicRoot);
    expect(result.scenes).toBe(modules.length);
    if (modules.length === 0) {
      expect(existsSync(footageRoot)).toBe(false);
      expect(result.problems).toEqual([footageRoot + " 없음"]);
    } else {
      expect(result.problems).toEqual([]);
      expect(result.scenes).toBeGreaterThan(0);
    }
    for (const [path, exports] of modules) {
      const id = basename(path, ".generated.ts");
      const manifest = JSON.parse(readFileSync(join(footageRoot, id, "manifest.json"), "utf8"));
      expect(manifest.id).toBe(id);
      const clips = Object.values(exports);
      expect(clips).toHaveLength(1);
      const [clip] = clips;
      expect(clip).toMatchObject({ id, durationSec: manifest.durationSec, label: manifest.label });
      for (const key of FOOTAGE_VARIANT_KEYS) {
        const { d, m } = manifest.variants[key];
        expect(clip.variants[key]).toEqual({ d, m });
      }
    }
  });

  it("제작 과정의 작화 탭은 녹화가 없으면 실제 원고 그림을, 있으면 해당 녹화의 포스터를 보여 준다", () => {
    const clip = workflowStageClip("art")?.clip;
    const recorded = existsSync(join(footageRoot, "editor-pen-stroke"));
    expect(clip?.id).toBe(recorded ? "editor-pen-stroke" : undefined);
    const { container } = render(createElement(MemoryRouter, {
      initialEntries: ["/about/workflow?stage=art"],
    }, createElement(WebtoonWorkflowPage)));
    const panel = container.querySelector("#workflow-stage-panel-art");
    expect(panel).not.toBeNull();
    const src = panel.querySelector("img")?.getAttribute("src");
    if (recorded) {
      const posters = Object.values(clip.variants).flatMap(({ d, m }) => [d.poster, m.poster]);
      expect(posters).toContain(src);
    } else {
      expect(panel.querySelector("video, .footage")).toBeNull();
      expect(panel.innerHTML).not.toContain("/brand/footage/");
      expect(src).toBe("/brand/manuscript-cards/create-wide.svg");
      expect(readFileSync(join(publicRoot, src), "utf8")).toContain('viewBox="0 0 960 720"');
    }
    expect(existsSync(join(publicRoot, src))).toBe(true);
  });
});
