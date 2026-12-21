import { BookOpen, MailOpen, UserRound, Users } from "lucide-react";
import type { ReactNode } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { ProductionHubDisclosure } from "./ProductionHubDisclosure";
import {
  ORGANIZATION_ROLE_LABELS,
  organizationRoleCan,
  type OrganizationAction,
  type OrganizationRole,
} from "./organization-model";

const ACTION_LABELS: Record<OrganizationAction, { readonly ko: string; readonly en: string }> = {
  "edit-profile": { ko: "프로필 편집", en: "Edit profile" },
  "manage-links": { ko: "팀 연결 관리", en: "Manage team links" },
  "post-notice": { ko: "공지 작성", en: "Post notices" },
  "view-rollup": { ko: "조직 현황 열람", en: "View rollup" },
};
const ACTIONS: readonly OrganizationAction[] = ["edit-profile", "manage-links", "post-notice", "view-rollup"];
const ROLES: readonly OrganizationRole[] = ["owner", "admin", "manager", "member", "guest"];

interface RollupSummary {
  readonly teams: readonly unknown[];
  readonly projectCount: number;
  readonly memberSlotCount: number;
  readonly pendingInvites: number;
  readonly missingCount: number;
}

function SectionCard({ title, children, hidden = false }: { title: string; children: ReactNode; hidden?: boolean }) {
  return (
    <section hidden={hidden} className="creator-workflow-panel rounded-2xl border border-line bg-card p-5">
      <h2 className="mb-4 text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

export function OrganizationRollupCard({
  hidden,
  rollup,
}: {
  readonly hidden: boolean;
  readonly rollup: RollupSummary;
}) {
  const bt = useBilingual("OrganizationHomePage");
  return (
    <SectionCard hidden={hidden} title={bt("조직 현황", "Organization rollup")}>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="min-w-0 rounded-lg border border-line bg-panel p-3">
          <dt className="flex flex-wrap items-center gap-1.5 text-sm text-fg-2">
            <Users className="size-4 text-accent" aria-hidden="true" />
            {bt("연결한 팀", "Linked teams")}
          </dt>
          <dd className="mt-1 text-xl font-bold tabular-nums">{rollup.teams.length}</dd>
        </div>
        <div className="min-w-0 rounded-lg border border-line bg-panel p-3">
          <dt className="flex flex-wrap items-center gap-1.5 text-sm text-fg-2">
            <BookOpen className="size-4 text-accent" aria-hidden="true" />
            {bt("연결 작품", "Linked projects")}
          </dt>
          <dd className="mt-1 text-xl font-bold tabular-nums">{rollup.projectCount}</dd>
        </div>
        <div className="min-w-0 rounded-lg border border-line bg-panel p-3">
          <dt className="flex flex-wrap items-center gap-1.5 text-sm text-fg-2">
            <UserRound className="size-4 text-accent" aria-hidden="true" />
            {bt("팀별 구성원 합", "Members across teams")}
          </dt>
          <dd className="mt-1 text-xl font-bold tabular-nums">{rollup.memberSlotCount}</dd>
        </div>
        <div className="min-w-0 rounded-lg border border-line bg-panel p-3">
          <dt className="flex flex-wrap items-center gap-1.5 text-sm text-fg-2">
            <MailOpen className="size-4 text-accent" aria-hidden="true" />
            {bt("대기 초대", "Pending invites")}
          </dt>
          <dd className="mt-1 text-xl font-bold tabular-nums">{rollup.pendingInvites}</dd>
        </div>
      </dl>
      {rollup.missingCount > 0 && (
        <p className="mt-3 text-sm text-warn">
          {formatI18nTemplate(
            bt(
              "연결한 팀 중 {v0}개는 지금 팀 목록에 없어서 합계에서 뺐어요. 나갔거나 삭제된 팀일 수 있어요.",
              "{v0} linked team(s) aren't in your current team list and were left out of the totals. They may be teams you left or that were deleted.",
            ),
            { v0: rollup.missingCount },
          )}
        </p>
      )}
      <ProductionHubDisclosure label={bt("집계 기준 안내", "How totals are counted")}>
        <p>
          {bt(
            "숫자는 연결한 팀들이 서버에 보고한 값을 더한 거예요. 구성원 수는 팀별로 더해서, 같은 사람이 여러 팀에 있으면 중복으로 세어져요.",
            "Figures are sums of the counters your linked teams report to the server. Member counts are per-team sums, so a person in several teams is counted more than once.",
          )}
        </p>
      </ProductionHubDisclosure>
    </SectionCard>
  );
}

export function OrganizationRoleMatrixCard({ hidden }: { readonly hidden: boolean }) {
  const bt = useBilingual("OrganizationHomePage");
  return (
    <SectionCard hidden={hidden} title={bt("조직 역할", "Organization roles")}>
      <ul className="space-y-3">
        {ROLES.map((role) => (
          <li key={role} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
            <strong className="mr-auto">{bt(ORGANIZATION_ROLE_LABELS[role].ko, ORGANIZATION_ROLE_LABELS[role].en)}</strong>
            {ACTIONS.map((action) => (
              <span
                key={action}
                className={`rounded-full border px-2 py-1 text-xs ${organizationRoleCan(role, action) ? "border-accent/45 bg-accent-soft text-fg" : "border-line text-fg-3"}`}
              >
                {bt(ACTION_LABELS[action].ko, ACTION_LABELS[action].en)}
                {organizationRoleCan(role, action) ? "" : bt(" 불가", " — no")}
              </span>
            ))}
          </li>
        ))}
      </ul>
      <ProductionHubDisclosure label={bt("조직 역할 권한 설명", "Role permission details")}>
        <p>
          {bt(
            "조직 역할은 조직 화면(프로필, 연결, 공지, 현황)을 다루는 권한이에요. 워크스페이스나 작품에 들어가는 권한은 아니에요. 구성원 초대와 역할 변경은 서버가 같은 역할 표로 확인해요. 직군 프리셋은 화면 편의 설정이라 이 권한과 상관없어요.",
            "Organization roles govern organization surfaces (profile, links, notices, rollup) only — they are not workspace or project access rights. Member invites and role changes are enforced by the server with this same role table. Role presets for jobs are usability settings and are unrelated to this permission model.",
          )}
        </p>
      </ProductionHubDisclosure>
    </SectionCard>
  );
}

export function OrganizationServerRoadmapCard({ hidden }: { readonly hidden: boolean }) {
  const bt = useBilingual("OrganizationHomePage");
  return (
    <SectionCard hidden={hidden} title={bt("서버 작업이 더 필요한 조직 기능", "Organization features that need a server contract")}>
      <ProductionHubDisclosure
        className="mt-0"
        label={bt("준비 중인 조직 기능 상세 보기", "View planned server features")}
        count={3}
      >
        <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-fg-2">
          <li>
            {bt(
              "조직 포인트 풀: 포인트 원장이 개인 단위라서, 조직 지갑과 배분을 하려면 서버 원장이 있어야 해요. 현금 결제와 충전은 만들지 않아요.",
              "Organization point pool — the point ledger is per-person today, so an organization wallet and distribution need a server ledger. No cash payments or top-ups will be added.",
            )}
          </li>
          <li>
            {bt(
              "조직 공용 라이브러리: 스튜디오가 함께 쓰는 소재, 폰트, 템플릿을 두려면 서버에서 라이브러리 공유 범위를 먼저 정해야 해요.",
              "Shared organization library — studio-wide assets, fonts, and templates need a library scope contract.",
            )}
          </li>
          <li>
            {bt(
              "조직 사용량 정책: 지금 무료 한도는 워크스페이스마다 따로 정해져 있어서, 조직 전체 한도를 두려면 서버 정책을 넓혀야 해요.",
              "Organization usage policy — current free limits are per-workspace, so organization-level limits need a server policy extension.",
            )}
          </li>
        </ul>
      </ProductionHubDisclosure>
    </SectionCard>
  );
}
