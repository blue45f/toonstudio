import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
const gate = readFileSync(
  new URL("../domains/creator/StudioBetaNoticeGate.tsx", import.meta.url),
  "utf8",
);
const storage = readFileSync(
  new URL("../domains/creator/workspace/beta-notice-storage.ts", import.meta.url),
  "utf8",
);
const bubble = readFileSync(
  new URL("../shared/components/site-header-beta-notice.tsx", import.meta.url),
  "utf8",
);
const mobileMenu = readFileSync(new URL("../shared/components/site-header-mobile-nav.tsx", import.meta.url), "utf8");
const workspaceMore = readFileSync(new URL("../shared/components/workspace/use-workspace-more-items.tsx", import.meta.url), "utf8");
const header = readFileSync(
  new URL("../shared/components/site-header.tsx", import.meta.url),
  "utf8",
);

describe("Studio beta notice wiring", () => {
  it("게이트는 만드는 화면(/create, /studio와 그 아래 에디터)에서만 스스로 연다: 홈은 대상이 아니다", () => {
    expect(app).toContain("const StudioBetaNoticeGate = lazy(");
    expect(app).toContain("<StudioBetaNoticeGate pathname={pathname} />");
    expect(app.indexOf("<StudioBetaNoticeGate pathname={pathname} />")).toBeLessThan(
      app.indexOf("<AppShell"),
    );
    expect(gate).toContain('return pathname === "/create" || isStudioRoutePathname(pathname);');
    expect(gate).not.toMatch(/new Set\(\[\s*"\/"/u);
  });

  it("App은 게이트와 같은 경로(/create, /studio 이하)에서 첫 방문 정책을 싣는다", () => {
    expect(app, "만들기 시작 화면(/create)에서도 첫 방문 정책을 실어야 첫 진입에 한 번 열린다").toContain(
      '{isStudioRoutePathname(pathname) || pathname === "/create" ? (',
    );
    expect(app, "이미 확인한 재방문자는 StudioBetaNoticeGate 청크를 요청하지 않는다").toContain(
      "!hasAcknowledgedStudioBetaNotice()",
    );
    expect(app, "홈은 베타 안내를 스스로 열지 않는다(머리의 BETA 칩으로만 연다)").not.toContain(
      '{isStudioRoutePathname(pathname) || pathname === "/" ? (',
    );
  });

  it("게이트는 첫 방문 정책과 저장만 갖고, 바닥에 고정된 띠를 그리지 않는다", () => {
    expect(gate).toContain("offerFirstVisitSiteBetaNotice(");
    expect(gate).toContain("acknowledgeStudioBetaNotice();");
    expect(gate).toContain("hasAcknowledgedStudioBetaNotice()");
    expect(gate).not.toMatch(/\bfixed\b/u);
    expect(gate).not.toMatch(/bottom-\[/u);
    expect(gate).not.toContain("useFirstRunNoticeHeight");
    // 머리가 없는 몰입 에디터에서도 그릴 수 있게 게이트가 말풍선 자리를 직접 둔다(머리에 자리가 있으면 그쪽이 그린다).
    expect(gate).toContain("<SiteBetaNoticeHost />");
    expect(storage).toContain("STUDIO_BETA_NOTICE_REVISION");
    expect(storage).toContain("STUDIO_BETA_NOTICE_STORAGE_KEY");
  });

  it("말풍선은 머리 아래 불투명 면 하나이고, 채움 단추·유리·모달 없이 세 가지 주의사항을 담는다", () => {
    expect(bubble).toContain('role="region"');
    // 알림 영역은 한 줄 문구뿐이다(말풍선 전체를 알림 영역으로 두면 '자세히'를 펼칠 때마다 통째로 다시 읽힌다).
    expect(bubble).toContain('<p aria-live="polite"');
    expect(bubble).not.toMatch(/<aside[^>]*aria-live/u);
    expect(bubble).not.toContain("aria-modal");
    expect(bubble).not.toContain('role="dialog"');
    expect(bubble).toContain("bg-panel");
    expect(bubble).toContain("shadow-[var(--elevation-2)]");
    expect(bubble).not.toMatch(/backdrop-(?:blur|filter)/u);
    expect(bubble).not.toMatch(/(?:^|[\s"])bg-accent(?:[\s"/]|$)/mu);
    expect(bubble).not.toMatch(/bottom-\[/u);
    expect(bubble).toContain("onClick={() => close(true)}");
    expect(bubble).toContain("저장 데이터 초기화 가능");
    expect(bubble).toContain("기능·정책 수시 변경");
    expect(bubble).toContain("중요한 작업은 별도 백업");
  });

  it("머리의 BETA는 표시이고, 안내는 전체 메뉴와 머리 더보기의 '베타 안내'로 다시 연다", () => {
    expect(header).toMatch(/<span data-site-brand-beta="true" className="site-header__beta">BETA<\/span>/u);
    expect(header).not.toContain("requestSiteBetaNotice");
    expect(mobileMenu).toMatch(/<button[\s\S]*?data-site-menu-beta-notice="true"/u);
    expect(mobileMenu).toContain("requestSiteBetaNotice(opener");
    expect(workspaceMore).toContain("requestSiteBetaNotice(workspaceMoreEntry()");
  });
});
