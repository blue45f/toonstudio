import { COMMUNITY_PARTICIPATION_PRIVACY_VERSION, COMMUNITY_PARTICIPATION_RETENTION_DAYS } from "@toonstudio/contracts/community-participation";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { AGE_OPTIONS, isParticipationAge, questionsFor, type ParticipationQuestion, type ParticipationRole } from "./participation-questions";
import { canCollectContact, selectParticipationAge, type ParticipationDraft } from "./participation-model";
import { PARTICIPATION_INPUT } from "./ParticipationQuestion";

interface ReviewProps {
  readonly participantRole: ParticipationRole;
  readonly draft: ParticipationDraft;
  readonly disabled: boolean;
  readonly onChange: (update: (previous: ParticipationDraft) => ParticipationDraft) => void;
  readonly questions?: readonly ParticipationQuestion[];
  readonly context?: "community" | "collaboration";
}

export function ParticipationReview({ participantRole: role, draft, disabled, onChange, questions = questionsFor(role), context = "community" }: ReviewProps) {
  const t = useBilingual("community.participation.review");
  const collaboration = context === "collaboration";
  const contactAllowed = canCollectContact(draft.ageGroup);
  const changeContact = (key: keyof ParticipationDraft["contact"], value: string) => onChange((previous) => ({ ...previous, contact: { ...previous.contact, [key]: value } }));

  return <div className="min-w-0 space-y-6">
    {(role === "updates" || collaboration) && <fieldset disabled={disabled} className="space-y-2">
      <legend className="mb-2 font-semibold">{collaboration ? t("연락을 원할 때만 연령대를 알려주세요", "Share an age group only if you want to be contacted") : t("먼저 연령대를 확인해 주세요", "First, confirm your age group")}</legend>
      <label htmlFor="updates-age" className="block text-sm">{t("연령대", "Age group")}</label>
      <select id="updates-age" className={PARTICIPATION_INPUT} value={draft.ageGroup} onChange={(event) => {
        const value = event.currentTarget.value;
        if (isParticipationAge(value)) onChange((previous) => selectParticipationAge(previous, value));
      }}>{AGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{t(option.ko, option.en)}</option>)}</select>
    </fieldset>}

    {role !== "updates" && <details className="rounded-xl border border-line bg-raised/40 p-4" open>
      <summary className="min-h-11 cursor-pointer font-semibold">{t("보낼 답변 확인", "Review your answers")}</summary>
      <dl className="space-y-3 text-sm">
        {questions.filter((question) => question.kind !== "review").map((question) => {
          const raw = question.kind === "age" ? draft.ageGroup : draft.answers[question.id];
          const values = Array.isArray(raw) ? raw : typeof raw === "string" && raw.trim() ? [raw] : [];
          const labels = values.map((value) => {
            const option = question.options?.find((item) => item.value === value);
            return option ? t(option.ko, option.en) : value;
          });
          const extras = [question.other, question.note].flatMap((extra) => {
            const value = extra ? draft.answers[extra.id] : undefined;
            if (extra === question.other && !values.includes("other")) return [];
            return typeof value === "string" && value.trim() ? [value] : [];
          });
          return <div key={question.id} className="border-t border-line pt-3">
            <dt className="font-medium text-fg">{t(question.ko, question.en)}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-fg-2">{[...labels, ...extras].join(" · ") || t("건너뜀", "Skipped")}</dd>
          </div>;
        })}
      </dl>
    </details>}

    <section className="rounded-xl border border-line p-4" aria-labelledby="participation-privacy-title">
      <h3 id="participation-privacy-title" className="font-semibold">{t("수집 항목과 사용 목적", "What we collect and why")}</h3>
      <p className="mt-2 text-sm leading-6 text-fg-2">{collaboration ? t(
        `툰스튜디오는 직접 선택한 팀 규모·전달 방식·협업의 어려움·인계 대기 구간·사용 의사와 역할·연령대·동의 기록을 팀 제작 수요 확인과 서비스 개선을 위해 ${COMMUNITY_PARTICIPATION_RETENTION_DAYS}일 동안 이용해요. 답변은 설문 응답으로 보관하며 실제 이용 실적과 구분해요. 기간이 끝나면 조회에서 제외하고 정기 정리 작업 때 원문을 삭제해요. 별도 연락 동의를 남기면 아래 이메일을 참여·소식 안내에 사용해요.`,
        `ToonStudio uses your selected team size, exchange methods, collaboration difficulty, handoff wait estimate, use intent, role, age group and consent record for ${COMMUNITY_PARTICIPATION_RETENTION_DAYS} days to understand team production needs and improve the service. Answers are stored as survey responses, separately from actual usage records. Expired responses are excluded from access and deleted by scheduled cleanup. With separate contact consent, your email is used for participation news and updates.`,
      ) : t(
        `툰스튜디오는 선택한 역할·연령대·답변·동의 기록을 참여 수요 확인과 서비스 개선을 위해 ${COMMUNITY_PARTICIPATION_RETENTION_DAYS}일 동안 이용해요. 기간이 끝나면 조회에서 제외하고 정기 정리 작업 때 원문을 삭제해요. 별도로 동의하면 아래 연락 정보도 참여·소식 안내에 사용해요.`,
        `ToonStudio uses your selected role, age group, answers, and consent record for ${COMMUNITY_PARTICIPATION_RETENTION_DAYS} days to understand participation needs and improve the service. Expired responses are excluded from access and their content is deleted by the scheduled cleanup. With separate consent, the contact details below are used for participation news and updates.`,
      )}</p>
      <p className="mt-2 text-sm leading-6 text-fg-2">{t("철회증으로 언제든 철회할 수 있어요. 철회 시 운영 데이터베이스의 답변·연락처 원문을 즉시 지우며 중복 처리를 막는 번호·해시·시각 기록은 남겨요. 기존 백업은 별도 백업 보관 정책에 따라 관리돼요.", "You can withdraw at any time using your receipt. Withdrawal immediately removes response and contact content from the operational database, while IDs, hashes, and timestamps remain to prevent duplicate processing. Existing backups are managed under the separate backup retention policy.")}</p>
      <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{t("개인정보 처리방침 (새 탭)", "Privacy policy (new tab)")}</Link>
      <p className="mt-2 text-sm text-fg-2">{t(`동의 안내 기준일: ${COMMUNITY_PARTICIPATION_PRIVACY_VERSION}`, `Consent notice version: ${COMMUNITY_PARTICIPATION_PRIVACY_VERSION}`)}</p>
      <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg py-2 text-sm leading-6">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent" disabled={disabled} checked={draft.storageConsent}
          onChange={(event) => { const checked = event.currentTarget.checked; onChange((previous) => ({ ...previous, storageConsent: checked })); }} />
        <span>{t("위 항목의 수집·보관에 동의하고 참여 내용을 보냅니다 (제출 필수)", "I agree to the collection and storage above and want to send my participation (required to submit)")}</span>
      </label>
    </section>

    <section className="space-y-3" aria-labelledby="participation-contact-title">
      <h3 id="participation-contact-title" className="font-semibold">{role === "updates" ? t("이메일로 소식 받기", "Receive updates by email") : collaboration ? t("팀 협업 이용 안내 받기 (선택)", "Team collaboration updates (optional)") : t("참여 안내 연락 (선택)", "Participation updates (optional)")}</h3>
      {!contactAllowed ? <p className="rounded-xl bg-raised p-4 text-sm leading-6 text-fg-2">{t(
        "만 14세 미만이거나 연령을 밝히지 않은 경우 연락처를 입력할 수 없어요. 설문은 연락처 없이 보낼 수 있어요.",
        "Contact details are unavailable if you are under 14 or prefer not to disclose your age. You can still send a survey without contact information.",
      )}</p> : <fieldset disabled={disabled} className="space-y-3">
        <legend className="sr-only">{t("연락 동의와 연락처", "Contact consent and details")}</legend>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm leading-6">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent" checked={draft.contactConsent}
            onChange={(event) => { const checked = event.currentTarget.checked; onChange((previous) => ({ ...previous, contactConsent: checked, ...(checked ? {} : { contact: { email: "", penName: "", portfolio: "", workDescription: "" } }) })); }} />
          <span>{t("연락 정보를 별도로 제공하고, 참여 안내와 서비스 소식을 받는 데 동의해요", "I separately agree to provide contact details and receive participation news and service updates")}</span>
        </label>
        {draft.contactConsent && <div className="space-y-4 rounded-xl border border-line p-4">
          <div>
            <label htmlFor="participation-email" className="mb-2 block text-sm font-medium">{t("이메일", "Email")}</label>
            <input id="participation-email" type="email" autoComplete="email" maxLength={254} value={draft.contact.email} className={PARTICIPATION_INPUT}
              onChange={(event) => changeContact("email", event.currentTarget.value)} />
          </div>
          {role === "creator" && !collaboration && <>
            <div>
              <label htmlFor="participation-pen-name" className="mb-2 block text-sm font-medium">{t("필명 (선택)", "Pen name (optional)")}</label>
              <input id="participation-pen-name" autoComplete="nickname" maxLength={80} value={draft.contact.penName} className={PARTICIPATION_INPUT}
                onChange={(event) => changeContact("penName", event.currentTarget.value)} />
            </div>
            <div>
              <label htmlFor="participation-portfolio" className="mb-2 block text-sm font-medium">{t("포트폴리오 HTTPS 주소 (선택)", "Portfolio HTTPS URL (optional)")}</label>
              <input id="participation-portfolio" type="url" inputMode="url" maxLength={300} value={draft.contact.portfolio} className={PARTICIPATION_INPUT}
                onChange={(event) => changeContact("portfolio", event.currentTarget.value)} />
            </div>
            <div>
              <label htmlFor="participation-work" className="mb-2 block text-sm font-medium">{t("작품 소개 (선택, 1,000자 이내)", "About your work (optional, up to 1,000 characters)")}</label>
              <textarea id="participation-work" rows={4} maxLength={1_000} value={draft.contact.workDescription} className={PARTICIPATION_INPUT}
                onChange={(event) => changeContact("workDescription", event.currentTarget.value)} />
            </div>
          </>}
        </div>}
      </fieldset>}
    </section>
  </div>;
}
