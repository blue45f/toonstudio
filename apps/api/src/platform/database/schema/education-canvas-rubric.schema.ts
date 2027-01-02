import {
  check,
  index,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { users } from "./auth.schema";
import { educationInstitutions, type EducationRubricAxis } from "./education.schema";

/**
 * Canvas 루브릭 기준 매핑.
 *
 * 기관의 Canvas 과제(course/assignment)마다 ToonStudio 5축 루브릭
 * 축을 Canvas 루브릭 기준(criterion) 식별자에 연결한다. 매핑이
 * 있으면 피드백 전송 때 코멘트와 함께 rubric_assessment(기준별
 * 점수)를 같은 Canvas API 호출로 보낸다. pointsPossible은 Canvas
 * 기준의 만점(기본값 5)으로, ToonStudio 1~5점 점수를 이 만점에
 * 비례해 환산한다. 매핑이 없으면 코멘트만 보낸다.
 */
export const educationCanvasRubricMappings = pgTable(
  "education_canvas_rubric_mapping",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    institutionId: text("institutionId")
      .notNull()
      .references(() => educationInstitutions.id, { onDelete: "cascade" }),
    canvasCourseId: text("canvasCourseId").notNull(),
    canvasAssignmentId: text("canvasAssignmentId").notNull(),
    axis: text("axis").$type<EducationRubricAxis>().notNull(),
    criterionId: text("criterionId").notNull(),
    pointsPossible: real("pointsPossible").notNull().default(5),
    createdBy: text("createdBy")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_canvas_rubric_mapping_axis").on(
      table.institutionId,
      table.canvasCourseId,
      table.canvasAssignmentId,
      table.axis,
    ),
    index("idx_education_canvas_rubric_mapping_assignment").on(
      table.institutionId,
      table.canvasCourseId,
      table.canvasAssignmentId,
    ),
    check(
      "education_canvas_rubric_mapping_axis_check",
      sql`${table.axis} in ('direction-composition', 'perspective-anatomy', 'lineart-pressure', 'balloon-readability', 'finish-polish')`,
    ),
    check(
      "education_canvas_rubric_mapping_criterion_check",
      sql`char_length(btrim(${table.criterionId})) between 1 and 128`,
    ),
    check(
      "education_canvas_rubric_mapping_points_check",
      sql`${table.pointsPossible} >= 0.5 and ${table.pointsPossible} <= 100`,
    ),
  ],
);
