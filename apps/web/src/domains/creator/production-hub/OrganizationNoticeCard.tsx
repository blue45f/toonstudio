import type { FormEvent } from "react";
import type { OrganizationDetail } from "@toonstudio/contracts/production-organization";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { commandOrganization } from "./organization-api";
import { ProductionHubDisclosure } from "./ProductionHubDisclosure";

interface OrganizationNoticeCardProps {
  readonly hidden: boolean;
  readonly detail: OrganizationDetail;
  readonly canNotice: boolean;
  readonly busy: boolean;
  readonly noticeBody: string;
  readonly onNoticeBodyChange: (value: string) => void;
  readonly onSubmitNotice: (event: FormEvent) => void;
  readonly onDeleteNotice: (
    task: () => Promise<unknown>,
    successMessage: string,
  ) => Promise<boolean>;
}

export function OrganizationNoticeCard({
  hidden,
  detail,
  canNotice,
  busy,
  noticeBody,
  onNoticeBodyChange,
  onSubmitNotice,
  onDeleteNotice,
}: OrganizationNoticeCardProps) {
  const bt = useBilingual("OrganizationHomePage");
  return (
    <section
      hidden={hidden}
      className="creator-workflow-panel rounded-2xl border border-line bg-card p-5"
    >
      <h2 className="mb-4 text-lg font-bold [word-break:keep-all]">
        {bt("조직 공지", "Organization notices")}
      </h2>
      {canNotice && (
        <form className="flex flex-col gap-3" onSubmit={onSubmitNotice}>
          <label className="flex flex-col gap-2 text-sm font-semibold">
            {bt("새 공지", "New notice")}
            <textarea
              maxLength={300}
              rows={2}
              className="rounded-lg border border-line bg-canvas px-3 py-2 text-fg"
              value={noticeBody}
              onChange={(event) => onNoticeBodyChange(event.target.value)}
              placeholder={bt("예: 다음 주 월요일 전체 회의", "e.g. All-hands next Monday")}
            />
          </label>
          <button
            type="submit"
            disabled={!noticeBody.trim() || busy}
            className={`${buttonClass({ className: "min-h-11" })} self-start`}
          >
            {bt("공지 등록", "Post notice")}
          </button>
        </form>
      )}
      {detail.notices.length === 0 ? (
        <p className="mt-4 text-sm text-fg-2">
          {bt("아직 등록한 공지가 없어요.", "No notices yet.")}
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {detail.notices.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-start gap-3 rounded-lg border border-line p-3"
            >
              <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm leading-6">{item.body}</p>
              <span className="text-xs text-fg-3">
                {item.authorName} · {new Date(item.createdAt).toLocaleDateString(getCurrentUiLocale())}
              </span>
              {canNotice && (
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex min-h-11 items-center px-2 underline"
                  onClick={() =>
                    void onDeleteNotice(
                      () =>
                        commandOrganization(detail.organization.id, detail.organization.revision, {
                          type: "delete-notice",
                          noticeId: item.id,
                        }),
                      bt("공지를 삭제했어요.", "Notice deleted."),
                    )
                  }
                >
                  {bt("삭제", "Delete")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ProductionHubDisclosure label={bt("공지 저장 안내", "Notice storage note")}>
        <p>
          {bt(
            "공지는 서버에 저장돼 조직 구성원 모두에게 똑같이 보여요.",
            "Notices are stored on the server and shown identically to every organization member.",
          )}
        </p>
      </ProductionHubDisclosure>
    </section>
  );
}
