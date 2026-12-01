import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./auth.schema";
import { creatorWorks } from "./creator.schema";
import { productionOrganizations } from "./organization.schema";
import { productionTeamWorkspaces } from "./team-workspace.schema";

const time = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** 조직 소유 세계관. 브라우저 안에만 있던 공유 세계관을 서버에 둔 것이다. */
export const orgWorldviews = pgTable("org_worldview", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => productionOrganizations.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  revision: integer("revision").notNull().default(0),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: time("created_at").notNull().defaultNow(),
  updatedAt: time("updated_at").notNull().defaultNow(),
}, (table) => [index("org_worldview_organization").on(table.organizationId),
  check("org_worldview_title_check", sql`char_length(btrim(${table.title})) between 1 and 60`),
  check("org_worldview_summary_check", sql`char_length(${table.summary}) <= 1000`),
  check("org_worldview_revision_check", sql`${table.revision} >= 0`)]);

/** 세계관 소속 캐릭터 시트. 작품 하나 단위인 스토리 바이블과 달리 조직 소유다. */
export const orgWorldviewCharacters = pgTable("org_worldview_character", {
  id: text("id").primaryKey(),
  worldviewId: text("worldview_id").notNull().references(() => orgWorldviews.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  roleTitle: text("role_title").notNull().default(""),
  faction: text("faction").notNull().default(""),
  description: text("description").notNull().default(""),
  revision: integer("revision").notNull().default(0),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: time("created_at").notNull().defaultNow(),
  updatedAt: time("updated_at").notNull().defaultNow(),
}, (table) => [index("org_worldview_character_worldview").on(table.worldviewId),
  check("org_worldview_character_name_check", sql`char_length(btrim(${table.name})) between 1 and 60`),
  check("org_worldview_character_description_check", sql`char_length(${table.description}) <= 2000`),
  check("org_worldview_character_revision_check", sql`${table.revision} >= 0`)]);

/** 작품별 권한. 연결된 작품이 세계관을 다루는 권한(read/edit/approve)이다. */
export const orgWorldviewWorkLinks = pgTable("org_worldview_work_link", {
  worldviewId: text("worldview_id").notNull().references(() => orgWorldviews.id, { onDelete: "cascade" }),
  workId: text("work_id").notNull().references(() => creatorWorks.id, { onDelete: "cascade" }),
  permission: text("permission").notNull(),
  linkedBy: text("linked_by").notNull().references(() => users.id),
  linkedAt: time("linked_at").notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.worldviewId, table.workId] }),
  index("org_worldview_work_link_work").on(table.workId, table.worldviewId),
  check("org_worldview_work_link_permission_check", sql`${table.permission} in ('read','edit','approve')`)]);

/** 변경 내역. 세계관이 바뀔 때마다 연결된 작품에 알리는 표면이다. */
export const orgWorldviewChanges = pgTable("org_worldview_change", {
  id: text("id").primaryKey(),
  worldviewId: text("worldview_id").notNull().references(() => orgWorldviews.id, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id").notNull().references(() => users.id),
  action: text("action").notNull(),
  summary: text("summary").notNull(),
  approvedBy: text("approved_by").references(() => users.id),
  approvedAt: time("approved_at"),
  createdAt: time("created_at").notNull().defaultNow(),
}, (table) => [index("org_worldview_change_worldview").on(table.worldviewId),
  check("org_worldview_change_action_check", sql`${table.action} in ('worldview-created','worldview-updated','character-added','character-updated','character-removed','work-linked','work-unlinked','work-permission-changed','change-approved','member-access-revoked')`),
  check("org_worldview_change_summary_check", sql`char_length(btrim(${table.summary})) between 1 and 300`)]);

/** 공용 라이브러리 소재 배치의 서버 저장. 판정 규칙 정본은 contracts/production-shared-library. */
export const sharedLibraryPlacements = pgTable("shared_library_placement", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  scope: text("scope").notNull(),
  ownerUserId: text("owner_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  workId: text("work_id").references(() => creatorWorks.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id").references(() => productionTeamWorkspaces.id, { onDelete: "cascade" }),
  organizationId: text("organization_id").references(() => productionOrganizations.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull().default(0),
  createdAt: time("created_at").notNull().defaultNow(),
  updatedAt: time("updated_at").notNull().defaultNow(),
}, (table) => [index("shared_library_placement_owner").on(table.ownerUserId),
  index("shared_library_placement_organization").on(table.organizationId),
  index("shared_library_placement_workspace").on(table.workspaceId),
  index("shared_library_placement_work").on(table.workId),
  check("shared_library_placement_kind_check", sql`${table.kind} in ('asset','brush','template')`),
  check("shared_library_placement_scope_check", sql`${table.scope} in ('personal','work','team','organization','market')`),
  check("shared_library_placement_revision_check", sql`${table.revision} >= 0`)]);
