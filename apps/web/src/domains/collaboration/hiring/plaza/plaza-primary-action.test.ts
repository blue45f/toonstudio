import { describe, expect, it } from "vitest";

import { pickPlazaPrimary, plazaPrimaryProps } from "./plaza-primary-action";
import type { PlazaPrimaryInput } from "./plaza-primary-action";

const BASE: PlazaPrimaryInput = {
  assignConfirmOpen: false,
  sheet: null,
  paneTab: "posts",
  postView: "list",
  talkHasText: false,
  currentStep: null,
};

describe("pickPlazaPrimary", () => {
  it("① 넣기 확인 줄이 열리면 무엇보다 먼저 assign-confirm", () => {
    expect(pickPlazaPrimary({ ...BASE, assignConfirmOpen: true, sheet: "presence", postView: "compose" })).toBe("assign-confirm");
  });

  it("② 시트·폼이 열리면 그 제출", () => {
    expect(pickPlazaPrimary({ ...BASE, sheet: "presence" })).toBe("presence-submit");
    expect(pickPlazaPrimary({ ...BASE, postView: "compose" })).toBe("post-submit");
    expect(pickPlazaPrimary({ ...BASE, sheet: "class" })).toBeNull();
  });

  it("③ 대화 탭은 입력에 글이 있을 때만 talk-send", () => {
    expect(pickPlazaPrimary({ ...BASE, paneTab: "talk", talkHasText: true })).toBe("talk-send");
    expect(pickPlazaPrimary({ ...BASE, paneTab: "talk" })).toBeNull();
  });

  it("④ 모집 상세 + 진행 줄이면 지금 단계", () => {
    expect(pickPlazaPrimary({ ...BASE, postView: "detail", currentStep: 3 })).toBe("step-3");
    expect(pickPlazaPrimary({ ...BASE, postView: "detail" })).toBeNull();
  });

  it("⑤ 모집 목록은 post-open, ⑥ 사람 탭은 없음", () => {
    expect(pickPlazaPrimary(BASE)).toBe("post-open");
    expect(pickPlazaPrimary({ ...BASE, paneTab: "people" })).toBeNull();
  });

  it("근접 카드·칸 카드가 떠도 입력에 없으니 채움이 옮겨 가지 않는다", () => {
    // 카드 상태는 입력 자체에 없다 — 같은 입력은 늘 같은 답.
    const walking = pickPlazaPrimary(BASE);
    const stopped = pickPlazaPrimary({ ...BASE });
    expect(walking).toBe(stopped);
  });

  it("plazaPrimaryProps 는 고른 단추만 채운다", () => {
    expect(plazaPrimaryProps("post-open", "post-open")["data-plaza-primary"]).toBe("true");
    expect(plazaPrimaryProps("post-open", "post-submit")["data-plaza-primary"]).toBeUndefined();
    expect(plazaPrimaryProps(null, "post-open").className).not.toContain("bg-accent");
  });
});
