import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { JOB_ART_LABELS, jobArt } from "./job-art";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../../../public");

describe("작업 분야 그림", () => {
  it("등록한 분야마다 실제 그림 파일이 있다", () => {
    for (const label of JOB_ART_LABELS) {
      const src = jobArt(label);
      expect(src, label).toMatch(/^\/brand\/ink-tide\/jobs\/[a-z-]+\.webp$/u);
      expect(fs.existsSync(path.join(PUBLIC_ROOT, (src ?? "").slice(1))), label).toBe(true);
    }
  });

  it("열두 가지 그림을 모두 쓴다", () => {
    const used = new Set(JOB_ART_LABELS.map((label) => path.basename(jobArt(label) ?? "")));
    expect([...used].sort()).toEqual(fs.readdirSync(path.join(PUBLIC_ROOT, "brand/ink-tide/jobs")).sort());
  });

  it("모르는 분야와 객체 기본 이름에는 그림을 지어내지 않는다", () => {
    expect(jobArt("요리")).toBeUndefined();
    expect(jobArt("toString")).toBeUndefined();
  });
});
