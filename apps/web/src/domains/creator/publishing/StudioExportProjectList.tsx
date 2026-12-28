import { ArrowRight } from "lucide-react";
import { useId, useState } from "react";

import { studioProjectSectionHref } from "../studio-project-views";
import { useStudioProjectLibrary } from "../studio-shell/useStudioProjectLibrary";
import { PublishingEmptyArt } from "./PublishingEmptyArt";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useGuestSession } from "@/domains/auth/public/session/guest-session";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const action = "inline-flex min-h-11 shrink-0 items-center gap-1 font-semibold text-accent hover:underline [word-break:keep-all]";

function ActiveProjects() {
  const bt = useBilingual("StudioExportProjectList");
  const locale = useI18n((state) => state.lang) === "ko" ? "ko" : "en";
  const library = useStudioProjectLibrary(locale, "active");
  const id = useId();
  const [choice, setChoice] = useState("");
  if (library.error) {
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-4">
        <p>{bt("이 기기의 작품 목록을 읽지 못했어요.", "Could not read works on this device.")}</p>
        <button type="button" className={action} onClick={library.reload}>{bt("다시 시도", "Try again")}</button>
      </div>
    );
  }
  if (!library.projects.length) {
    return (
      <div
        data-export-project-empty="true"
        className="flex flex-col items-start gap-3 sm:flex-row sm:items-center"
      >
        <PublishingEmptyArt kind="storyboard" className="w-full max-w-[12rem] shrink-0 sm:w-40" />
        <div className="min-w-0 space-y-2">
          <p className="text-sm text-fg-2 [word-break:keep-all]">
            {bt("이 기기에서 작업 중인 작품이 없어요.", "No active works on this device.")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11 [word-break:keep-all]" })}
              href="/create"
            >
              {bt("새 작품 시작하기", "Start a work")}
            </Link>
            <Link className={action} href="/studio/import">{bt("원고 가져오기", "Import artwork")}</Link>
          </div>
        </div>
      </div>
    );
  }
  const work = library.projects.find((project) => project.id === choice);
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      <label htmlFor={id} className="font-medium">{bt("이 기기에서 내보낼 작품", "Work to export from this device")}</label>
      <select id={id} className="min-h-11 w-full min-w-0 max-w-md truncate rounded-lg border border-line bg-canvas px-3 text-fg"
        value={work?.id ?? ""} onChange={(event) => setChoice(event.target.value)}>
        <option value="">{bt("작품 선택", "Choose a work")}</option>
        {library.projects.map((project) => (
          <option key={project.id} value={project.id}>{project.title} · {dates.format(new Date(project.lastOpenedAt))}</option>
        ))}
      </select>
      {work && (
        <Link href={studioProjectSectionHref(work.id, "export", "preflight")} className={action} prefetch={false}>
          {bt("내보내기 열기", "Open export")} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

/** 작업 홈과 같은 접근 조건이다. 게시 주소의 작품 번호를 개인 원고 번호로 해석하지 않는다. */
export default function StudioExportProjectList() {
  const bt = useBilingual("StudioExportProjectList");
  const { ready, status, data } = useSession();
  const { isGuest } = useGuestSession();
  if (!ready) return <p role="status">{bt("작업 공간을 여는 중…", "Opening your workspace…")}</p>;
  if (status !== "authenticated" && !isGuest) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 [word-break:keep-all]">
        <p>{bt("작업 홈에서 로그인하거나 게스트로 시작하면 내 작품을 볼 수 있어요.", "Sign in or continue as a guest on Work home to see your work.")}</p>
        <Link className={action} href="/home">{bt("작업 홈 열기", "Open Work home")}</Link>
      </div>
    );
  }
  return <ActiveProjects key={data?.user?.id ?? "guest"} />;
}
