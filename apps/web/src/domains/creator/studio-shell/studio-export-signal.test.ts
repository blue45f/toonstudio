import { describe, expect, it } from "vitest";

import type { StudioExportPreflightResult } from "../export/export-preflight";
import { buildExportPreflightReport } from "../export/studio-export-preflight-report";
import { studioExportSignal } from "./studio-export-signal";

const NO_FACTS = { blockedAssets: 0, warningAssets: 0, localization: 0, comments: 0 };

function report(widthPx: number) {
  return buildExportPreflightReport({
    target: "webtoon-platform",
    format: "png",
    widthPx,
    heightPx: 3200,
    segmentHeightsPx: [3200],
    segmentBytes: [1024],
    phone: {
      cuts: [{ id: "a", topY: 0, bottomY: 1400 }, { id: "b", topY: 1600, bottomY: 3000 }],
      bubbles: [{ id: "t", text: "", fontSizePx: 28, topY: 0, bottomY: 64 }],
      sliceBoundaryYsPx: [],
    },
    provenance: { aiGeneratedCount: 0, disclosurePrepared: false, sidecarReceiptPlanned: false },
  });
}

function result(...codes: readonly (readonly [string, "error" | "warning"])[]) {
  return { findings: codes.map(([code, severity]) => ({ code, severity })) } as unknown as StudioExportPreflightResult;
}

describe("studioExportSignal", () => {
  it("남은 문제가 없으면 보고서의 통과 수만 센다", () => {
    const live = report(800);
    const signal = studioExportSignal({ report: live, result: null, facts: NO_FACTS, requireRights: true });
    expect(signal.grade).toBe("pass");
    expect(signal.counts).toEqual(live.counts);
  });

  it("검사와 보고서가 같은 문제를 가리키면 무거운 쪽으로 한 번만 센다", () => {
    const live = report(720);
    expect(live.counts).toMatchObject({ blocked: 0, warn: 1 });
    const signal = studioExportSignal({
      report: live, result: result(["width-exact", "error"]), facts: NO_FACTS, requireRights: true,
    });
    expect(signal.counts).toEqual({ ...live.counts, blocked: 1, warn: 0 });
    expect(signal.items[0]).toMatchObject({ id: "spec:width", grade: "blocked" });
  });

  it("이미 고친 문제는 예전 검사에 남아 있어도 차단으로 세지 않는다", () => {
    const signal = studioExportSignal({
      report: report(800), result: result(["width-exact", "error"], ["rights-blocked", "error"]), facts: NO_FACTS, requireRights: true,
    });
    expect(signal.grade).toBe("pass");
  });

  it("보고서에 없는 검사 항목과 작품 상태를 빠뜨리지 않는다", () => {
    const live = report(800);
    const facts = { blockedAssets: 2, warningAssets: 1, localization: 0, comments: 3 };
    const signal = studioExportSignal({
      report: live, result: result(["missing-fonts", "error"], ["rights-blocked", "error"]), facts, requireRights: true,
    });
    expect(signal.counts).toEqual({ pass: live.counts.pass, warn: 2, blocked: 2 });
    expect(studioExportSignal({ report: live, result: null, facts, requireRights: false }).counts.blocked).toBe(0);
  });

  it("크기를 알 수 없으면 통과로 보이지 않는다", () => {
    expect(studioExportSignal({ report: null, result: null, facts: NO_FACTS, requireRights: true }).grade).toBe("blocked");
  });
});
