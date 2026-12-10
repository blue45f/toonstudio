import type { ClassroomConversationMessage, ClassroomConversationStatus } from "@toonstudio/contracts/classroom-conversation";
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { users } from "./auth.schema";
import { educationClasses, educationClassMembers } from "./education.schema";

/** 학생이 명시적으로 제출한 사본. 개인 대화 저장소와 연결하거나 자동 수집하지 않는다. */
export const educationConversationShares = pgTable("education_conversation_share", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  classId: text("classId").notNull().references(() => educationClasses.id, { onDelete: "cascade" }),
  studentId: text("studentId").notNull().references(() => users.id, { onDelete: "cascade" }),
  studentMembershipId: text("studentMembershipId").notNull()
    .references(() => educationClassMembers.id, { onDelete: "cascade" }),
  membershipJoinedAt: timestamp("membershipJoinedAt", { mode: "date", withTimezone: true }).notNull(),
  requestId: text("requestId").notNull(),
  requestDigest: text("requestDigest"),
  title: text("title").notNull(),
  messages: jsonb("messages").$type<readonly ClassroomConversationMessage[]>().notNull(),
  status: text("status").$type<ClassroomConversationStatus>().notNull().default("pending"),
  revision: integer("revision").notNull().default(1),
  consentVersion: integer("consentVersion").notNull(),
  consentedAt: timestamp("consentedAt", { mode: "date", withTimezone: true }).notNull(),
  revokedAt: timestamp("revokedAt", { mode: "date", withTimezone: true }),
  reviewedBy: text("reviewedBy").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewedAt", { mode: "date", withTimezone: true }),
  reviewReason: text("reviewReason").notNull().default(""),
  createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("uq_education_conversation_request").on(table.classId, table.studentId, table.requestId),
  index("idx_education_conversation_class_created").on(table.classId, table.createdAt, table.id),
  index("idx_education_conversation_student_created").on(table.studentId, table.createdAt, table.id),
  check("education_conversation_status_check", sql`${table.status} in ('pending', 'approved', 'rejected', 'revoked')`),
  check("education_conversation_revision_check", sql`${table.revision} > 0`),
  check("education_conversation_consent_check", sql`${table.consentVersion} = 1`),
  check("education_conversation_title_check", sql`char_length(${table.title}) between 2 and 100`),
  check("education_conversation_reason_check", sql`char_length(${table.reviewReason}) <= 1000`),
  check("education_conversation_messages_check", sql`jsonb_typeof(${table.messages}) = 'array' and jsonb_array_length(${table.messages}) <= 50 and octet_length(${table.messages}::text) <= 200000`),
  check("education_conversation_revocation_check", sql`(
    ${table.status} = 'revoked' and ${table.revokedAt} is not null and ${table.messages} = '[]'::jsonb
      and ${table.requestDigest} is null and ${table.reviewReason} = '' and ${table.reviewedBy} is null and ${table.reviewedAt} is null
    ) or (
    ${table.status} <> 'revoked' and ${table.revokedAt} is null and jsonb_array_length(${table.messages}) between 1 and 50
      and ${table.requestDigest} is not null
    )`),
]);
