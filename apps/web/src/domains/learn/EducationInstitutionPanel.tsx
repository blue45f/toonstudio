import { Building2, GraduationCap } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from "react";

import {
  createEducationClass,
  createEducationClassInvite,
  createEducationInstitution,
  fetchEducationClasses,
  fetchEducationClassInvites,
  fetchEducationClassMembers,
  fetchEducationLicenses,
  fetchMyEducationClasses,
  fetchMyEducationInstitutions,
  formatEducationKrw,
  joinEducationClass,
  recordEducationLicense,
  voidEducationLicense,
  type EducationClass,
  type EducationClassInvite,
  type EducationClassMember,
  type EducationClassRole,
  type EducationInstitution,
  type EducationInstitutionKind,
  type EducationLicense,
} from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  CLASSROOM_TEMPLATES,
  type ClassroomPlan,
} from "./learning-classroom";
import { EducationCanvasConnectionPanel } from "./EducationCanvasConnectionPanel";
import { EducationCanvasRubricMappingPanel } from "./EducationCanvasRubricMappingPanel";
import { FiveAxisRubricVisualizer } from "./LearnVisualDiagrams";

const LazyEducationClassroomPanel = lazy(() =>
  import("./EducationClassroomPanel").then((m) => ({
    default: m.EducationClassroomPanel,
  })),
);

const LazyEducationLtiPanel = lazy(() =>
  import("./EducationLtiPanel").then((m) => ({
    default: m.EducationLtiPanel,
  })),
);

const INSTITUTION_KINDS: readonly {
  id: EducationInstitutionKind;
  labelKo: string;
}[] = [
  { id: "university", labelKo: "대학·학과" },
  { id: "academy", labelKo: "학원" },
  { id: "public", labelKo: "공공기관" },
  { id: "online", labelKo: "온라인 교육" },
];

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

/**
 * 기관 계정·반 개설·초대·일괄 이용권 장부 패널.
 *
 * 기관 소유자가 기관을 만들고 반을 개설한다. 강사·학생은 초대 코드로
 * 반에 들어오고, 내가 속한 반 목록에서 다시 찾을 수 있다.
 * 일괄 이용권은 실결제가 아니라 장부 기록만 한다.
 */
export function EducationInstitutionPanel({
  localPlan,
  onLoadServerPlan,
}: {
  readonly localPlan: ClassroomPlan;
  readonly onLoadServerPlan: (plan: ClassroomPlan) => void;
}) {
  const bt = useBilingual("EducationInstitutionPanel");
  const [institutions, setInstitutions] = useState<readonly EducationInstitution[]>([]);
  const [myClasses, setMyClasses] = useState<
    readonly {
      class: EducationClass;
      institutionName: string;
      role: EducationClassRole;
    }[]
  >([]);
  const [selectedInstitutionId, setSelectedInstitutionId] = useState<string | null>(null);
  const [classes, setClasses] = useState<readonly EducationClass[]>([]);
  const [selectedClass, setSelectedClass] = useState<EducationClass | null>(null);
  const [members, setMembers] = useState<readonly EducationClassMember[]>([]);
  const [invites, setInvites] = useState<readonly EducationClassInvite[]>([]);
  const [licenses, setLicenses] = useState<readonly EducationLicense[]>([]);
  const [lastInviteCode, setLastInviteCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [institutionName, setInstitutionName] = useState("");
  const [institutionKind, setInstitutionKind] = useState<EducationInstitutionKind>("academy");
  const [institutionRegion, setInstitutionRegion] = useState("");
  const [institutionEmail, setInstitutionEmail] = useState("");
  const [className, setClassName] = useState("");
  const [classTemplateId, setClassTemplateId] = useState("webtoon-foundation");
  const [classDescription, setClassDescription] = useState("");
  const [inviteRole, setInviteRole] = useState<EducationClassRole>("student");
  const [joinCode, setJoinCode] = useState("");
  const [licenseSeats, setLicenseSeats] = useState(30);
  const [licenseAmountKrw, setLicenseAmountKrw] = useState(990_000);
  const [licenseNote, setLicenseNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const selectedInstitution = institutions.find(
    (institution) => institution.id === selectedInstitutionId,
  );

  const refreshMine = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mine, joined] = await Promise.all([
        fetchMyEducationInstitutions(),
        fetchMyEducationClasses(),
      ]);
      setInstitutions(mine.items);
      setMyClasses(joined.items);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("기관 목록을 불러오지 못했어요.", "Could not load institutions."),
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [bt]);

  useEffect(() => {
    void refreshMine();
  }, [refreshMine]);

  async function selectInstitution(institutionId: string) {
    setSelectedInstitutionId(institutionId);
    setSelectedClass(null);
    setClasses([]);
    setLicenses([]);
    setError(null);
    try {
      const [classList, licenseList] = await Promise.all([
        fetchEducationClasses(institutionId),
        fetchEducationLicenses(institutionId),
      ]);
      setClasses(classList.items);
      setLicenses(licenseList.items);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("반 목록을 불러오지 못했어요.", "Could not load classes."),
        ),
      );
    }
  }

  async function selectClass(classRow: EducationClass) {
    setSelectedClass(classRow);
    setMembers([]);
    setInvites([]);
    setLastInviteCode(null);
    setError(null);
    try {
      const [memberList, inviteList] = await Promise.all([
        fetchEducationClassMembers(classRow.id),
        fetchEducationClassInvites(classRow.id),
      ]);
      setMembers(memberList.items);
      setInvites(inviteList.items);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("반 구성원을 불러오지 못했어요.", "Could not load class members."),
        ),
      );
    }
  }

  async function handleCreateInstitution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const { institution } = await createEducationInstitution({
        name: institutionName,
        kind: institutionKind,
        region: institutionRegion || undefined,
        contactEmail: institutionEmail || undefined,
      });
      setInstitutions((current) => [institution, ...current]);
      setInstitutionName("");
      setInstitutionRegion("");
      setInstitutionEmail("");
      setMessage(bt("기관 계정을 만들었어요.", "Institution created."));
      await selectInstitution(institution.id);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("기관 계정을 만들지 못했어요.", "Could not create the institution."),
        ),
      );
    }
  }

  async function handleCreateClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedInstitution) return;
    setError(null);
    setMessage(null);
    try {
      const { class: classRow } = await createEducationClass(
        selectedInstitution.id,
        {
          name: className,
          templateId: classTemplateId,
          description: classDescription || undefined,
        },
      );
      setClasses((current) => [...current, classRow]);
      setClassName("");
      setClassDescription("");
      setMessage(bt("반을 개설했어요.", "Class created."));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("반을 개설하지 못했어요.", "Could not create the class."),
        ),
      );
    }
  }

  async function handleCreateInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedClass) return;
    setError(null);
    setMessage(null);
    try {
      const { invite, code } = await createEducationClassInvite(
        selectedClass.id,
        { role: inviteRole },
      );
      setInvites((current) => [invite, ...current]);
      setLastInviteCode(code);
      setMessage(
        bt(
          "초대 코드를 만들었어요. 아래 코드를 강사·학생에게 직접 전달하세요.",
          "Invite code created. Share the code below directly with the instructor or student.",
        ),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("초대 코드를 만들지 못했어요.", "Could not create the invite code."),
        ),
      );
    }
  }

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const { class: joinedClass } = await joinEducationClass(joinCode);
      setJoinCode("");
      setMessage(
        bt(
          `'${joinedClass.name}' 반에 들어갔어요.`,
          `Joined the class '${joinedClass.name}'.`,
        ),
      );
      const joined = await fetchMyEducationClasses();
      setMyClasses(joined.items);
      await selectClass(joinedClass);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("초대 코드로 들어가지 못했어요.", "Could not join with the invite code."),
        ),
      );
    }
  }

  async function handleRecordLicense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedInstitution) return;
    setError(null);
    setMessage(null);
    try {
      const { license } = await recordEducationLicense(selectedInstitution.id, {
        seats: licenseSeats,
        amountKrw: licenseAmountKrw,
        note: licenseNote || undefined,
      });
      setLicenses((current) => [license, ...current]);
      setLicenseNote("");
      setMessage(
        bt(
          "이용권을 장부에 기록했어요. 실결제가 아니라 약정 기록이에요.",
          "License recorded in the ledger. This is a commitment record, not a real payment.",
        ),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("이용권을 기록하지 못했어요.", "Could not record the license."),
        ),
      );
    }
  }

  async function handleVoidLicense(licenseId: string) {
    if (!selectedInstitution) return;
    setError(null);
    setMessage(null);
    setBusyId(licenseId);
    try {
      const { license } = await voidEducationLicense(
        selectedInstitution.id,
        licenseId,
      );
      setLicenses((current) =>
        current.map((row) => (row.id === license.id ? license : row)),
      );
      setMessage(bt("이용권 기록을 취소했어요.", "License record voided."));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("이용권 기록을 취소하지 못했어요.", "Could not void the license record."),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      className="academy-education-institution"
      aria-labelledby="academy-education-institution-title"
    >
      <div className="learn-section-heading">
        <div>
          <p className="learn-eyebrow">{bt("기관 반 관리", "Institution classes")}</p>
          <h2 id="academy-education-institution-title">
            {bt("학과·학원 반을 서버에서 관리해요", "Manage school and academy classes on the server")}
          </h2>
        </div>
        <button
          type="button"
          className={buttonClass({ variant: "outline", size: "sm" })}
          onClick={() => void refreshMine()}
          disabled={loading}
        >
          {bt("새로고침", "Refresh")}
        </button>
      </div>

      <div className="mb-4 grid gap-3 rounded-xl border border-line bg-panel p-3 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center">
        <img
          src="/brand/illustrated-20260928/background-classroom-640.webp"
          alt={bt("기관 반 운영 및 클래스룸 일러스트", "Institution classroom illustration")}
          loading="lazy"
          decoding="async"
          className="h-20 w-full rounded-lg border border-line object-cover"
        />
        <div className="min-w-0 space-y-1 text-xs text-fg-2 [word-break:keep-all]">
          <p className="inline-flex items-center gap-1.5 font-bold text-fg">
            <Building2 size={14} className="text-accent" aria-hidden="true" />
            <span>{bt("기관 반 개설 · 초대 코드 · 표준 루브릭", "Classes, invite codes, and standard rubric")}</span>
          </p>
          <p className="inline-flex items-center gap-1.5">
            <GraduationCap size={14} aria-hidden="true" />
            <span>{bt("반마다 5축 실기 루브릭과 포트폴리오 ZIP 내보내기를 연결할 수 있어요.", "Connect the 5-axis rubric and portfolio ZIP exports per class.")}</span>
          </p>
        </div>
      </div>

      {loading && <p className="learn-small" role="status">{bt("불러오는 중…", "Loading…")}</p>}
      {error && <p className="learn-caution" role="alert">{error}</p>}
      {message && <p className="learn-small" role="status">{message}</p>}

      <form className="academy-assignment-form" onSubmit={handleCreateInstitution}>
        <h3>{bt("기관 계정 만들기", "Create an institution account")}</h3>
        <label htmlFor="academy-education-institution-name">
          {bt("기관 이름", "Institution name")}
          <input
            id="academy-education-institution-name"
            maxLength={80}
            required
            value={institutionName}
            placeholder={bt("예: 서울 만화 학원", "e.g. Seoul Comics Academy")}
            onChange={(event) => setInstitutionName(event.currentTarget.value)}
          />
        </label>
        <div className="academy-assignment-row">
          <label htmlFor="academy-education-institution-kind">
            {bt("기관 종류", "Institution type")}
            <select
              id="academy-education-institution-kind"
              value={institutionKind}
              onChange={(event) =>
                setInstitutionKind(event.currentTarget.value as EducationInstitutionKind)
              }
            >
              {INSTITUTION_KINDS.map((kind) => (
                <option key={kind.id} value={kind.id}>
                  {kind.labelKo}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="academy-education-institution-region">
            {bt("지역", "Region")}
            <input
              id="academy-education-institution-region"
              maxLength={40}
              value={institutionRegion}
              placeholder={bt("예: 서울", "e.g. Seoul")}
              onChange={(event) => setInstitutionRegion(event.currentTarget.value)}
            />
          </label>
        </div>
        <label htmlFor="academy-education-institution-email">
          {bt("연락 메일", "Contact email")}
          <input
            id="academy-education-institution-email"
            type="email"
            maxLength={160}
            value={institutionEmail}
            placeholder="academy@example.kr"
            onChange={(event) => setInstitutionEmail(event.currentTarget.value)}
          />
        </label>
        <button type="submit" className={buttonClass({ variant: "solid" })}>
          {bt("기관 계정 만들기", "Create institution")}
        </button>
      </form>

      <form className="academy-assignment-form" onSubmit={handleJoin}>
        <h3>{bt("초대 코드로 반 들어가기", "Join a class with an invite code")}</h3>
        <label htmlFor="academy-education-join-code">
          {bt("초대 코드", "Invite code")}
          <input
            id="academy-education-join-code"
            maxLength={12}
            required
            value={joinCode}
            placeholder="ABCD1234EFGH"
            onChange={(event) =>
              setJoinCode(event.currentTarget.value.toUpperCase())
            }
          />
        </label>
        <button type="submit" className={buttonClass({ variant: "solid" })}>
          {bt("반 들어가기", "Join class")}
        </button>
      </form>

      {myClasses.length > 0 && (
        <div className="academy-education-my-classes">
          <h3>{bt("내가 속한 반", "My classes")}</h3>
          <ul className="academy-education-submission-list">
            {myClasses.map((row) => (
              <li key={row.class.id} className="academy-assignment-card">
                <div>
                  <span>
                    {row.institutionName} ·{" "}
                    {row.role === "instructor" ? bt("강사", "Instructor") : bt("학생", "Student")}
                  </span>
                  <span className="academy-assignment-top-actions">
                    <button type="button" onClick={() => void selectClass(row.class)}>
                      {bt("반 열기", "Open class")}
                    </button>
                  </span>
                </div>
                <h4>{row.class.name}</h4>
              </li>
            ))}
          </ul>
        </div>
      )}

      {institutions.length === 0 && !loading && (
        <div className="learn-empty">
          <h3>{bt("아직 만든 기관이 없어요.", "No institutions yet.")}</h3>
          <p>{bt("위 양식으로 기관 계정을 만들면 반을 개설할 수 있어요.", "Create an institution account above to open classes.")}</p>
        </div>
      )}

      {institutions.length > 0 && (
        <div className="academy-education-institution-list">
          <h3>{bt("내 기관", "My institutions")}</h3>
          <ul className="academy-education-submission-list">
            {institutions.map((institution) => (
              <li key={institution.id} className="academy-assignment-card">
                <div>
                  <span>
                    {institution.kindLabel}
                    {institution.region ? ` · ${institution.region}` : ""}
                  </span>
                  <span className="academy-assignment-top-actions">
                    <button
                      type="button"
                      aria-pressed={selectedInstitutionId === institution.id}
                      onClick={() => void selectInstitution(institution.id)}
                    >
                      {bt("반 보기", "View classes")}
                    </button>
                  </span>
                </div>
                <h4>{institution.name}</h4>
              </li>
            ))}
          </ul>
        </div>
      )}

      {selectedInstitution && (
        <div className="academy-education-classes">
          <h3>
            {selectedInstitution.name} · {bt("반", "Classes")}
          </h3>
          <form className="academy-assignment-form" onSubmit={handleCreateClass}>
            <h4>{bt("반 개설", "Open a class")}</h4>
            <label htmlFor="academy-education-class-name">
              {bt("반 이름", "Class name")}
              <input
                id="academy-education-class-name"
                maxLength={80}
                required
                value={className}
                placeholder={bt("예: 웹툰 기초 1반", "e.g. Webtoon Basics Class 1")}
                onChange={(event) => setClassName(event.currentTarget.value)}
              />
            </label>
            <div className="academy-assignment-row">
              <label htmlFor="academy-education-class-template">
                {bt("수업 템플릿", "Lesson template")}
                <select
                  id="academy-education-class-template"
                  value={classTemplateId}
                  onChange={(event) => setClassTemplateId(event.currentTarget.value)}
                >
                  {CLASSROOM_TEMPLATES.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label htmlFor="academy-education-class-description">
              {bt("반 설명", "Class description")}
              <input
                id="academy-education-class-description"
                maxLength={1200}
                value={classDescription}
                onChange={(event) => setClassDescription(event.currentTarget.value)}
              />
            </label>
            <button type="submit" className={buttonClass({ variant: "solid" })}>
              {bt("반 개설", "Open class")}
            </button>
          </form>

          {classes.length === 0 && (
            <p className="learn-small">{bt("아직 개설된 반이 없어요.", "No classes opened yet.")}</p>
          )}
          <ul className="academy-education-submission-list">
            {classes.map((classRow) => (
              <li key={classRow.id} className="academy-assignment-card">
                <div>
                  <span>
                    {classRow.templateId}
                    {classRow.status !== "active" ? ` · ${bt("보관됨", "Archived")}` : ""}
                  </span>
                  <span className="academy-assignment-top-actions">
                    <button
                      type="button"
                      aria-pressed={selectedClass?.id === classRow.id}
                      onClick={() => void selectClass(classRow)}
                    >
                      {bt("반 관리", "Manage class")}
                    </button>
                  </span>
                </div>
                <h4>{classRow.name}</h4>
                {classRow.description && <p>{classRow.description}</p>}
              </li>
            ))}
          </ul>

          <div className="academy-education-licenses">
            <h4>{bt("기관 일괄 이용권 (장부)", "Bulk institution licenses (ledger)")}</h4>
            <p className="learn-small">
              {bt(
                "사업자 등록 전이라 실제 결제가 아니라 장부 기록만 해요. 결제 연동은 후속 과제예요.",
                "Before business registration, this is a ledger record only, not a real payment. Payment integration is a follow-up task.",
              )}
            </p>
            <form className="academy-assignment-form" onSubmit={handleRecordLicense}>
              <div className="academy-assignment-row">
                <label htmlFor="academy-education-license-seats">
                  {bt("좌석 수", "Seats")}
                  <input
                    id="academy-education-license-seats"
                    type="number"
                    min={1}
                    max={10000}
                    required
                    value={licenseSeats}
                    onChange={(event) => setLicenseSeats(Number(event.currentTarget.value))}
                  />
                </label>
                <label htmlFor="academy-education-license-amount">
                  {bt("금액 (원)", "Amount (KRW)")}
                  <input
                    id="academy-education-license-amount"
                    type="number"
                    min={0}
                    max={100000000}
                    required
                    value={licenseAmountKrw}
                    onChange={(event) => setLicenseAmountKrw(Number(event.currentTarget.value))}
                  />
                </label>
              </div>
              <label htmlFor="academy-education-license-note">
                {bt("메모", "Note")}
                <input
                  id="academy-education-license-note"
                  maxLength={1200}
                  value={licenseNote}
                  placeholder={bt("예: 2026년 2학기 일괄 이용권", "e.g. Fall 2026 bulk license")}
                  onChange={(event) => setLicenseNote(event.currentTarget.value)}
                />
              </label>
              <button type="submit" className={buttonClass({ variant: "solid" })}>
                {bt("이용권 장부에 기록", "Record license in ledger")}
              </button>
            </form>
            {licenses.length > 0 && (
              <ul className="academy-education-submission-list">
                {licenses.map((license) => (
                  <li key={license.id} className="academy-assignment-card">
                    <div>
                      <span>
                        {license.seats}
                        {bt("석", " seats")} · {formatEducationKrw(license.amountKrw)} ·{" "}
                        {license.status === "recorded" ? bt("기록됨", "Recorded") : bt("취소됨", "Voided")}
                      </span>
                      {license.status === "recorded" && (
                        <span className="academy-assignment-top-actions">
                          <button
                            type="button"
                            disabled={busyId === license.id}
                            onClick={() => void handleVoidLicense(license.id)}
                          >
                            {bt("취소", "Void")}
                          </button>
                        </span>
                      )}
                    </div>
                    {license.note && <p>{license.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Suspense fallback={null}>
            <LazyEducationLtiPanel institutionId={selectedInstitution.id} />
          </Suspense>
          <EducationCanvasConnectionPanel institutionId={selectedInstitution.id} />
          <EducationCanvasRubricMappingPanel institutionId={selectedInstitution.id} />
          <FiveAxisRubricVisualizer
            scores={{ "lineart-pressure": 4, "finish-polish": 4, "perspective-anatomy": 4, "balloon-readability": 5, "direction-composition": 5 }}
            title={bt("기관 반 표준 5축 실기 평가 구성", "Institution standard 5-axis rubric")}
          />
        </div>
      )}

      {selectedClass && (
        <div className="academy-education-class-detail">
          <h3>
            {selectedClass.name} · {bt("구성원·초대", "Members & invites")}
          </h3>
          <form className="academy-assignment-form" onSubmit={handleCreateInvite}>
            <h4>{bt("초대 코드 만들기", "Create an invite code")}</h4>
            <label htmlFor="academy-education-invite-role">
              {bt("초대할 역할", "Role to invite")}
              <select
                id="academy-education-invite-role"
                value={inviteRole}
                onChange={(event) =>
                  setInviteRole(event.currentTarget.value as EducationClassRole)
                }
              >
                <option value="student">{bt("학생", "Student")}</option>
                <option value="instructor">{bt("강사", "Instructor")}</option>
              </select>
            </label>
            <button type="submit" className={buttonClass({ variant: "solid" })}>
              {bt("초대 코드 만들기", "Create invite code")}
            </button>
          </form>
          {lastInviteCode && (
            <p className="learn-caution" role="status">
              {bt(
                `초대 코드: ${lastInviteCode} — 이 코드는 한 번만 보여요. 강사·학생에게 직접 전달하세요.`,
                `Invite code: ${lastInviteCode} — this code is shown only once. Share it directly with the instructor or student.`,
              )}
            </p>
          )}
          {invites.length > 0 && (
            <ul className="academy-education-submission-list">
              {invites.map((invite) => (
                <li key={invite.id} className="academy-assignment-card">
                  <div>
                    <span>
                      {invite.roleLabel} · {bt("사용", "Used")} {invite.usedCount}/{invite.maxUses} ·{" "}
                      {bt("만료", "Expires")} {invite.expiresAt.slice(0, 10)}
                      {invite.revokedAt ? ` · ${bt("취소됨", "Revoked")}` : ""}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <h4>{bt("구성원", "Members")}</h4>
          {members.length === 0 && (
            <p className="learn-small">{bt("아직 구성원이 없어요. 초대 코드로 강사·학생을 초대하세요.", "No members yet. Invite instructors and students with an invite code.")}</p>
          )}
          <ul className="academy-education-submission-list">
            {members.map((member) => (
              <li key={member.id} className="academy-assignment-card">
                <div>
                  <span>
                    {member.userId.slice(0, 8)} · {member.roleLabel} ·{" "}
                    {member.status === "active" ? bt("활동 중", "Active") : bt("제외됨", "Removed")}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <Suspense fallback={null}>
            <LazyEducationClassroomPanel
              classId={selectedClass.id}
              className={selectedClass.name}
              localPlan={localPlan}
              onLoadServerPlan={onLoadServerPlan}
            />
          </Suspense>
        </div>
      )}
    </section>
  );
}
