import { describe, expect, it } from "vitest";

import { StudioEcosystemEventsService } from "./studio-ecosystem-events.service";
import type { StudioEcosystemService } from "./studio-ecosystem.service";
import {
  PlazaHandoffOpsService,
  parsePsdHeaderBase64,
} from "./plaza-handoff-ops.service";

function buildPsdHeaderBase64(opts: {
  width: number;
  height: number;
  colorMode: 1 | 3 | 4;
}): string {
  const buf = Buffer.alloc(26);
  buf.write("8BPS", 0, "ascii");
  buf.writeUInt16BE(1, 4); // PSD v1
  buf.writeUInt16BE(4, 12); // channels
  buf.writeUInt32BE(opts.height, 14);
  buf.writeUInt32BE(opts.width, 18);
  buf.writeUInt16BE(8, 22); // 8-bit
  buf.writeUInt16BE(opts.colorMode, 24);
  return buf.toString("base64");
}

describe("PlazaHandoffOpsService (5대 확장 기능: 신뢰 배지·인계 팩·PSD 규격 점검·합평 보드)", () => {
  it("주관적 별점 대신 승인 잠금 1회 통과율·정시 마감률 기반 객관 배지를 산출한다", () => {
    const events = new StudioEcosystemEventsService();
    const service = new PlazaHandoffOpsService(events);

    expect(service.listTrustBadges().items).toEqual([]);
    expect(() => service.recordVerifiedHandoff({
      avatarId: "av-new", handoffReference: "self", deliveredOnTime: true, passedFirstLock: true,
    }, "av-new")).toThrow(/자기 인계/);

    let latest = service.recordVerifiedHandoff({
      avatarId: "av-new",
      nickname: "신규선화_민서",
      handoffReference: "handoff-1",
      deliveredOnTime: true,
      passedFirstLock: true,
      responseMinutes: 8,
    }, "pd-1");
    expect(() => service.recordVerifiedHandoff({
      avatarId: "av-new", handoffReference: "handoff-1",
      deliveredOnTime: true, passedFirstLock: true,
    }, "pd-1")).toThrow(/이미 기록/);
    expect(latest.badgeTier).toBe("unverified");

    service.recordVerifiedHandoff({
      avatarId: "av-new", handoffReference: "handoff-2",
      deliveredOnTime: true, passedFirstLock: true, responseMinutes: 7,
    }, "pd-1");
    latest = service.recordVerifiedHandoff({
      avatarId: "av-new", handoffReference: "handoff-3",
      deliveredOnTime: true, passedFirstLock: true, responseMinutes: 9,
    }, "pd-2");
    expect(latest.verifiedHandoffCount).toBe(3);
    expect(latest.badgeTier).toBe("verified-handoff");
    expect(latest.distinctReporterCount).toBe(2);
    expect(latest.basis).toBe("reporter-declared");

    // 한 기록자가 혼자 쌓은 기록만으로는 배지가 오르지 않는다.
    const solo = new PlazaHandoffOpsService();
    let soloLatest = solo.recordVerifiedHandoff({
      avatarId: "av-solo", handoffReference: "s-1",
      deliveredOnTime: true, passedFirstLock: true,
    }, "only-reporter");
    for (const ref of ["s-2", "s-3", "s-4"]) {
      soloLatest = solo.recordVerifiedHandoff({
        avatarId: "av-solo", handoffReference: ref,
        deliveredOnTime: true, passedFirstLock: true,
      }, "only-reporter");
    }
    expect(soloLatest.verifiedHandoffCount).toBe(4);
    expect(soloLatest.distinctReporterCount).toBe(1);
    expect(soloLatest.badgeTier).toBe("unverified");
  });

  it("실제 파티의 인계 팩은 파티를 만든 사람만 정할 수 있어 제3자 선점이 막힌다", () => {
    const ecosystem = {
      plazaPartyCreatorUserId: (partyId: string) =>
        partyId === "party-real-01" ? "party-owner" : null,
    } as unknown as StudioEcosystemService;
    const service = new PlazaHandoffOpsService(undefined, ecosystem);
    const kit = {
      workTitle: "선점 시도", canvasWidthPx: 1440, dpi: 300, colorProfile: "sRGB" as const,
      brushSpecKo: "x", perspectiveGuideKo: "y", colorChips: [],
    };
    expect(() => service.saveStarterKit("party-real-01", kit, "intruder")).toThrow(/권한/);
    expect(service.saveStarterKit("party-real-01", kit, "party-owner").partyId)
      .toBe("party-real-01");
  });

  it("파티별 스타일시트·컬러칩·브러시 인계 팩을 저장하고 PSD(8BPS) 바이너리 헤더 및 필수 핀 잠금을 대조한다", () => {
    const service = new PlazaHandoffOpsService();

    const savedKit = service.saveStarterKit("party-rofan-01", {
      workTitle: "황녀의 시간 시계탑",
      canvasWidthPx: 1440,
      dpi: 300,
      colorProfile: "sRGB",
      brushSpecKo: "주선 G펜 6px · 필압 40%",
      perspectiveGuideKo: "실내 1점 투시",
      colorChips: [{ roleKo: "여주 눈동자", hex: "#7c3aed" }],
    }, "party-owner");
    expect(() => service.saveStarterKit("party-rofan-01", {
      workTitle: "탈취", canvasWidthPx: 1440, dpi: 300, colorProfile: "sRGB",
      brushSpecKo: "x", perspectiveGuideKo: "y", colorChips: [],
    }, "intruder")).toThrow(/권한/);
    expect(savedKit.colorChips[0]?.hex).toBe("#7C3AED");

    const okHeader = buildPsdHeaderBase64({
      width: 1440,
      height: 8000,
      colorMode: 3, // RGB
    });
    expect(parsePsdHeaderBase64(okHeader)).toEqual({
      widthPx: 1440,
      heightPx: 8000,
      colorProfile: "sRGB",
    });

    const passRes = service.inspectManuscriptPreflight({
      partyId: "party-rofan-01",
      fileName: "ep01_cut03.psd",
      headerBase64: okHeader,
      reportedDpi: 300,
      changedLayerNames: ["선화_여주_수정"],
      unresolvedMandatoryPinCount: 0,
    }, "party-owner");
    expect(passRes.passed).toBe(true);
    expect(passRes.parsedFromBinary).toBe(true);
    expect(passRes.issues).toHaveLength(0);

    const badCmykHeader = buildPsdHeaderBase64({
      width: 1200,
      height: 8000,
      colorMode: 4, // CMYK
    });
    const blockRes = service.inspectManuscriptPreflight({
      partyId: "party-rofan-01",
      fileName: "ep01_cut03_wrong.psd",
      headerBase64: badCmykHeader,
      reportedDpi: 72,
      changedLayerNames: [],
      unresolvedMandatoryPinCount: 2,
    }, "party-owner");
    // 빈 입력은 통과가 아니라 확인 불가로 막힌다.
    const emptyRes = service.inspectManuscriptPreflight({
      partyId: "party-rofan-01",
      fileName: "empty.psd",
    }, "party-owner");
    expect(emptyRes.passed).toBe(false);
    expect(emptyRes.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["missing_width", "missing_dpi", "missing_color_profile"]),
    );

    expect(blockRes.passed).toBe(false);
    expect(blockRes.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining([
        "width_mismatch",
        "dpi_mismatch",
        "color_profile_mismatch",
        "no_changed_layers",
        "unresolved_mandatory_pins",
      ]),
    );
  });

  it("웹툰 학원·대학 만화창작과 무상 합평 클래스룸(0원)을 개설하고 미해결 핀 과제 승인을 잠근다", () => {
    const service = new PlazaHandoffOpsService();

    const room = service.createAcademyClassroom({
      institutionName: "한국웹툰대학교 만화창작과",
      courseTitle: "2학기 디지털 웹툰 제작실습",
      instructorName: "박지훈 교수",
      cohortSize: 32,
    }, "instructor-1");
    expect(room.feeKrw).toBe(0);
    expect(room.inviteCode).toMatch(/^ACAD-/u);

    const lockedSub = service.submitClassroomCut(room.classroomId, {
      studentName: "학부생_김서윤",
      episodeCutLabel: "중간과제 1화 1~10컷",
      inviteCode: room.inviteCode,
      unresolvedPinCount: 1,
      passedSpecPreflight: true,
    }, "student-1");
    expect(lockedSub.approvalLocked).toBe(true);

    const unlockedSub = service.submitClassroomCut(room.classroomId, {
      studentName: "학부생_김서윤",
      episodeCutLabel: "중간과제 1화 재제출본",
      inviteCode: room.inviteCode,
      unresolvedPinCount: 0,
      passedSpecPreflight: true,
    }, "student-1");
    expect(() => service.submitClassroomCut(room.classroomId, {
      studentName: "외부인", episodeCutLabel: "침입", passedSpecPreflight: true,
    }, "outsider")).toThrow(/초대 코드/);
    expect(service.listAcademyClassrooms("outsider").items[0]?.inviteCode).toBeUndefined();
    expect(unlockedSub.approvalLocked).toBe(false);
  });
});
