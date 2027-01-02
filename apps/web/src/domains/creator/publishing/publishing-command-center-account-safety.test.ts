import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createDefaultCreatorPublicationDirective } from "@/shared/lib/creator-publication-contract";
import { publicationActionLabel, scheduleLabel, visibilityLabel } from "./publish-review-safety";

const source = readFileSync(
  new URL("../StudioPublishingCommandCenter.tsx", import.meta.url),
  "utf8",
);

describe("Studio publishing command center account safety wiring", () => {
  it("renders the account review in the canonical final review", () => {
    expect(source).toContain('import { StudioPublishAccountReviewCard }');
    expect(source).toContain("<StudioPublishAccountReviewCard");
    expect(source).toContain("identity={publisherIdentity}");
    expect(source).toContain("visibility={directive.visibility}");
  });

  it("blocks publish both at the action and mutation boundaries until confirmed", () => {
    expect(source).toContain('if (intent === "publish" && !publisherConfirmed)');
    expect(source).toContain('(step === "review" && (!preflight.canPublish || !publisherConfirmed))');
    expect(source).toContain("setPublisherConfirmed(false);");
  });

  it("clears a stale completion receipt as soon as the saved work changes", () => {
    expect(source).toContain("if (workId && publishResult)");
    expect(source).toContain("navigate(buildStudioPublishResultHref(workId), { replace: true })");
  });

  it("persists editor handoff provenance and the selected 3:4 cover contract", () => {
    expect(source).toContain("resolveStudioPublicationOrigin");
    expect(source).toContain("studioHandoff: handoffContext !== null");
    expect(source).toContain("writeStudioPublicationCover");
    expect(source).toContain("createStudioPublicationCoverDataUrl(selectedCoverPage.src");
    expect(source).toContain('aria-label="표지 초점 위치"');
  });
});

describe("Studio publishing command labels", () => {
  it("keeps action, visibility and schedule labels for all existing modes", () => {
    const base = createDefaultCreatorPublicationDirective("Asia/Seoul");
    expect(publicationActionLabel(base, false)).toBe("작품 게시");
    expect(publicationActionLabel(base, true)).toBe("수정사항 게시");
    expect(visibilityLabel(base)).toBe("전체 공개");
    expect(scheduleLabel(base)).toBe("확인 즉시 공개");
    const privateDraft = { ...base, visibility: "private" as const };
    expect(publicationActionLabel(privateDraft, true)).toBe("비공개로 저장");
    expect(visibilityLabel(privateDraft)).toBe("비공개");
    expect(scheduleLabel(privateDraft)).toBe("게시하지 않고 초안 유지");
    const unlisted = { ...base, visibility: "unlisted" as const, mode: "scheduled" as const, scheduledAt: null };
    expect(publicationActionLabel(unlisted, false)).toBe("게시 예약");
    expect(publicationActionLabel(unlisted, true)).toBe("게시 예약 변경");
    expect(visibilityLabel(unlisted)).toBe("링크 공개");
    expect(scheduleLabel(unlisted)).toBe("예약 시각 미입력");
    const scheduledAt = "2027-01-02T03:00:00.000Z";
    expect(scheduleLabel({ ...unlisted, scheduledAt })).toBe(new Intl.DateTimeFormat("ko-KR", {
      dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul",
    }).format(new Date(scheduledAt)));
    expect(scheduleLabel({ ...unlisted, scheduledAt, timeZone: "invalid/timezone" })).toBe(scheduledAt);
  });
});
