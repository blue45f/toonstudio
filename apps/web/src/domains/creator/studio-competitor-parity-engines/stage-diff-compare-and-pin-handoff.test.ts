import { describe, expect, it } from "vitest";

import {
  convertMeetingNoteToPinTicket,
  createStageCompareSession,
  syncStageCompareViewport,
} from "./stage-diff-compare-and-pin-handoff";

describe("stage-diff-compare-and-pin-handoff", () => {
  it("computes deterministic immutable fingerprint diff across production stages and syncs viewports", () => {
    const session = createStageCompareSession({
      sessionId: "cmp-ep12-cut04",
      cutId: "ep12-cut04",
      left: {
        stage: "line_art",
        revision: 3,
        contentHash: "a".repeat(64),
        layerHashes: {
          "layer-sketch": "1111",
          "layer-ink": "2222",
          "layer-draft-note": "9999",
        },
        updatedAtIso: "2026-12-01T08:00:00Z",
        authorName: "선화 담당",
      },
      right: {
        stage: "final_render",
        revision: 7,
        contentHash: "b".repeat(64),
        layerHashes: {
          "layer-sketch": "1111",
          "layer-ink": "3333",
          "layer-color": "4444",
          "layer-fx": "5555",
        },
        updatedAtIso: "2026-12-01T11:30:00Z",
        authorName: "마감 담당",
      },
      initialViewport: { zoom: 1.5, panX: 20, panY: -10, splitCurtainRatio: 0.4 },
    });

    expect(session.fingerprintDiff.identical).toBe(false);
    expect(session.fingerprintDiff.addedLayers).toEqual(["layer-color", "layer-fx"]);
    expect(session.fingerprintDiff.removedLayers).toEqual(["layer-draft-note"]);
    expect(session.fingerprintDiff.changedLayers).toEqual(["layer-ink"]);
    expect(session.fingerprintDiff.unchangedLayers).toEqual(["layer-sketch"]);
    expect(Object.isFrozen(session.left.layerHashes)).toBe(true);

    // Synchronized viewport update clamps curtain ratio to [0, 1] and preserves immutability
    const synced = syncStageCompareViewport(session, {
      zoom: 2.25,
      panX: -48,
      panY: 16,
      splitCurtainRatio: 1.8, // clamped to 1
    });
    expect(synced.leftViewport).toEqual({
      zoom: 2.25,
      panX: -48,
      panY: 16,
      splitCurtainRatio: 1,
    });
    expect(synced.rightViewport).toEqual(synced.leftViewport);
    expect(session.leftViewport.zoom).toBe(1.5); // original session unmutated

    // Unlocked mode moves only source pane while keeping curtain synchronized
    const unlocked = syncStageCompareViewport(synced, {
      syncLocked: false,
      sourcePane: "right",
      zoom: 3.0,
      splitCurtainRatio: -0.5, // clamped to 0
    });
    expect(unlocked.rightViewport.zoom).toBe(3);
    expect(unlocked.leftViewport.zoom).toBe(2.25);
    expect(unlocked.leftViewport.splitCurtainRatio).toBe(0);
    expect(unlocked.rightViewport.splitCurtainRatio).toBe(0);
  });

  it("extracts meeting notes into canvas pins & assistant tickets and enforces duplicate idempotency", () => {
    const transcript = [
      "- [선화] 긴급: 주인공 왼손 펜선 겹침 정리 (0.34, 0.62)",
      "2. 배경 3D 창문 투시 각도 수정 요청 (1.4, -0.2)",
      "• 식자 말풍선 꼬리 위치 조정",
      "- [선화] 긴급: 주인공 왼손 펜선 겹침 정리 (0.34, 0.62)", // intra-batch duplicate
    ].join("\n");

    const first = convertMeetingNoteToPinTicket({
      meetingId: "mtg-2026-12-01",
      episodeId: "ep-14",
      cutId: "cut-09",
      transcriptText: transcript,
    });

    expect(first.ok).toBe(true);
    expect(first.tickets).toHaveLength(3);
    expect(first.skippedDuplicateKeys).toHaveLength(1);

    const [lineTicket, bgTicket, letteringTicket] = first.tickets;
    expect(lineTicket!.stage).toBe("line_art");
    expect(lineTicket!.assigneeRole).toBe("line_assistant");
    expect(lineTicket!.priority).toBe("high");
    expect(lineTicket!.canvasPin.x).toBe(0.34);
    expect(lineTicket!.canvasPin.y).toBe(0.62);

    // Out-of-bounds coordinates clamped safely to [0, 1]
    expect(bgTicket!.assigneeRole).toBe("bg3d_assistant");
    expect(bgTicket!.canvasPin.x).toBe(1);
    expect(bgTicket!.canvasPin.y).toBe(0);

    expect(letteringTicket!.stage).toBe("final_render");
    expect(letteringTicket!.assigneeRole).toBe("lettering_assistant");

    // Re-running with existing idempotency keys emits zero duplicates
    const second = convertMeetingNoteToPinTicket({
      meetingId: "mtg-2026-12-01",
      episodeId: "ep-14",
      cutId: "cut-09",
      transcriptText: transcript,
      existingIdempotencyKeys: first.tickets.map((t) => t.idempotencyKey),
    });
    expect(second.ok).toBe(true);
    expect(second.tickets).toHaveLength(0);
    expect(second.skippedDuplicateKeys).toHaveLength(4);
  });

  it("fails closed on empty/whitespace meeting notes and empty identifiers", () => {
    const empty = convertMeetingNoteToPinTicket({
      meetingId: "mtg-1",
      episodeId: "ep-1",
      cutId: "cut-1",
      transcriptText: "   \n -  \n  •  ",
    });
    expect(empty.ok).toBe(false);
    expect(empty.errorCode).toBe("EMPTY_MEETING_NOTE");
    expect(empty.tickets).toHaveLength(0);

    const badId = convertMeetingNoteToPinTicket({
      meetingId: "  ",
      episodeId: "ep-1",
      cutId: "cut-1",
      transcriptText: "선화 수정",
    });
    expect(badId.ok).toBe(false);
    expect(badId.errorCode).toBe("INVALID_IDENTIFIER");
  });
});
