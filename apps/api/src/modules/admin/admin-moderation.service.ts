import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { and, desc, eq, or, sql, type SQL } from "drizzle-orm";

import {
  creatorWorkComments,
  creatorWorks,
  db,
  dbClient,
  fanPostReplies,
  fanPosts,
  feedbackPosts,
  reviews,
  users,
} from "../../platform/database";
import { deleteFanPost, ensureCommunityTables } from "../../server/community";

import { 
  toNumber, escapeLike, parsePositiveInt, requireAdminUser, ensureAdminSchema, 
  logAuditAction
} from "./admin-types";

async function requireReportTransition(
  rowsAffected: number,
  lookup: { sql: string; args: string[] },
  missingMessage: string,
) {
  if (rowsAffected > 0) return;

  const current = await dbClient.execute(lookup);
  if (!current.rows.length) throw new BadRequestException({ error: missingMessage });
  throw new ConflictException({
    code: "report_already_processed",
    message: "신고가 이미 처리되었습니다. 최신 목록을 확인해 주세요.",
  });
}

@Injectable()
export class AdminModerationService {
async setContentVisibility(userId: string, type: string, id: string, hidden: boolean) {
    await requireAdminUser(userId);
    let rows: { id: string }[];
    if (type === "review") {
      rows = await db.update(reviews).set({ hidden }).where(eq(reviews.id, id)).returning({ id: reviews.id });
    } else if (type === "fan_post") {
      rows = await db.update(fanPosts).set({ hidden }).where(eq(fanPosts.id, id)).returning({ id: fanPosts.id });
    } else if (type === "feedback_post") {
      rows = await db.update(feedbackPosts).set({ hidden }).where(eq(feedbackPosts.id, id)).returning({ id: feedbackPosts.id });
    } else if (type === "creator_work") {
      rows = await db.update(creatorWorks).set({ hidden }).where(eq(creatorWorks.id, id)).returning({ id: creatorWorks.id });
    } else if (type === "creator_work_comment") {
      rows = await db
        .update(creatorWorkComments)
        .set({ hidden })
        .where(eq(creatorWorkComments.id, id))
        .returning({ id: creatorWorkComments.id });
    } else {
      throw new BadRequestException({ error: "지원하지 않는 콘텐츠 타입이에요." });
    }
    if (!rows.length) throw new BadRequestException({ error: "대상 게시물을 찾을 수 없어요." });
    void logAuditAction(userId, "CONTENT_VISIBILITY_CHANGE", type, id, { hidden });
    return { ok: true, id, hidden };
  }

async listCommunityPosts(
    userId: string,
    query: { scope?: string | null; q?: string | null; visibility?: string | null; limit?: number | string | null } = {}
  ) {
    await requireAdminUser(userId);
    await ensureCommunityTables();

    const limit = parsePositiveInt(query.limit, 50, 1, 200);
    const search = String(query.q ?? "").trim().toLowerCase();
    const scope = String(query.scope ?? "").trim();
    const visibility = query.visibility === "hidden" ? "hidden" : query.visibility === "visible" ? "visible" : "all";

    const conds: SQL[] = [];
    if (scope) conds.push(eq(fanPosts.scope, scope));
    if (visibility === "hidden") conds.push(eq(fanPosts.hidden, true));
    if (visibility === "visible") conds.push(eq(fanPosts.hidden, false));
    if (search) {
      const pattern = `%${escapeLike(search)}%`;
      const cond = or(
        sql`lower(${fanPosts.title}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${fanPosts.text}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${fanPosts.targetLabel}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(coalesce(${users.name}, '')) LIKE ${pattern} ESCAPE '\\'`
      );
      if (cond) conds.push(cond);
    }

    let postQuery = db
      .select({
        id: fanPosts.id,
        scope: fanPosts.scope,
        targetId: fanPosts.targetId,
        targetLabel: fanPosts.targetLabel,
        kind: fanPosts.kind,
        title: fanPosts.title,
        text: fanPosts.text,
        images: fanPosts.images,
        hidden: fanPosts.hidden,
        createdAt: fanPosts.createdAt,
        authorId: users.id,
        authorName: users.name,
        authorEmail: users.email,
        replyCount: sql<number>`(
          SELECT count(*) FROM fan_post_reply r WHERE r."postId" = ${fanPosts.id}
        )`.as("replyCount"),
      })
      .from(fanPosts)
      .innerJoin(users, eq(fanPosts.userId, users.id))
      .$dynamic();
    if (conds.length > 0) {
      const whereClause = conds.length === 1 ? conds[0] : and(...conds);
      if (whereClause) postQuery = postQuery.where(whereClause);
    }

    const rows = await postQuery.orderBy(desc(fanPosts.createdAt)).limit(limit);
    return {
      items: rows.map((row) => ({
        id: row.id,
        scope: row.scope,
        targetId: row.targetId,
        targetLabel: row.targetLabel,
        kind: row.kind,
        title: row.title,
        excerpt: String(row.text ?? "").slice(0, 160),
        imageCount: Array.isArray(row.images) ? row.images.length : 0,
        hidden: row.hidden,
        createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
        author: { id: row.authorId, name: row.authorName, email: row.authorEmail },
        replyCount: toNumber(row.replyCount),
      })),
      meta: { limit, visibility, scope: scope || "all", generatedAt: new Date().toISOString() },
    };
  }

async deleteCommunityPost(userId: string, postId: string) {
    const admin = await requireAdminUser(userId);
    if (!postId) throw new BadRequestException({ error: "postId가 필요해요." });
    const result = await deleteFanPost(admin.id, postId, true);
    if (!result.deleted) throw new BadRequestException({ error: "대상 게시물을 찾을 수 없어요." });
    void logAuditAction(userId, "COMMUNITY_POST_DELETE", "fan_post", postId, {});
    return { ok: true, id: postId };
  }

async clearCommunityPostAttachments(userId: string, postId: string) {
    await requireAdminUser(userId);
    await ensureCommunityTables();
    if (!postId) throw new BadRequestException({ error: "postId가 필요해요." });
    const rows = await db.update(fanPosts).set({ images: [] }).where(eq(fanPosts.id, postId)).returning({ id: fanPosts.id });
    if (!rows.length) throw new BadRequestException({ error: "대상 게시물을 찾을 수 없어요." });
    void logAuditAction(userId, "COMMUNITY_POST_ATTACHMENTS_CLEAR", "fan_post", postId, {});
    return { ok: true, id: postId, imageCount: 0 };
  }

async listModerationComments(userId: string, query: { q?: string; limit?: number | string } = {}) {
    await requireAdminUser(userId);
    await ensureCommunityTables();
    const limit = parsePositiveInt(query.limit, 50, 1, 200);
    const search = String(query.q ?? "").trim().toLowerCase();

    const conds: SQL[] = [];
    if (search) {
      const pattern = `%${escapeLike(search)}%`;
      conds.push(sql`lower(${fanPostReplies.text}) LIKE ${pattern} ESCAPE '\\'`);
    }

    const rows = await db
      .select({
        id: fanPostReplies.id,
        postId: fanPostReplies.postId,
        userId: fanPostReplies.userId,
        text: fanPostReplies.text,
        createdAt: fanPostReplies.createdAt,
        authorName: users.name,
        authorEmail: users.email,
      })
      .from(fanPostReplies)
      .leftJoin(users, eq(fanPostReplies.userId, users.id))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(fanPostReplies.createdAt))
      .limit(limit);

    return { items: rows };
  }

async listModerationReviews(userId: string, query: { q?: string; limit?: number | string } = {}) {
    await requireAdminUser(userId);
    const limit = parsePositiveInt(query.limit, 50, 1, 200);
    const search = String(query.q ?? "").trim().toLowerCase();

    const conds: SQL[] = [];
    if (search) {
      const pattern = `%${escapeLike(search)}%`;
      conds.push(sql`lower(${reviews.text}) LIKE ${pattern} ESCAPE '\\'`);
    }

    const rows = await db
      .select({
        id: reviews.id,
        titleId: reviews.titleId,
        userId: reviews.userId,
        text: reviews.text,
        hidden: reviews.hidden,
        createdAt: reviews.createdAt,
        authorName: users.name,
        authorEmail: users.email,
      })
      .from(reviews)
      .leftJoin(users, eq(reviews.userId, users.id))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(reviews.createdAt))
      .limit(limit);

    return { items: rows };
  }

async getBannedWords(userId: string) {
    await requireAdminUser(userId);
    await ensureAdminSchema();
    const result = await dbClient.execute("SELECT id, word, category, \"createdBy\", \"createdAt\" FROM admin_banned_words ORDER BY \"createdAt\" DESC");
    return { items: result.rows };
  }

async addBannedWord(userId: string, word: string, category = "general") {
    const admin = await requireAdminUser(userId);
    await ensureAdminSchema();
    const trimmed = typeof word === "string" ? word.trim() : "";
    if (!trimmed) throw new BadRequestException("금칙어를 입력해 주세요.");
    const safeCategory = typeof category === "string" && category.trim() ? category.trim().slice(0, 40) : "general";
    const id = crypto.randomUUID();
    const inserted = await dbClient.execute({
      sql: `INSERT INTO admin_banned_words (id, word, category, "createdBy", "createdAt") VALUES (?, ?, ?, ?, now()) ON CONFLICT (word) DO NOTHING RETURNING id, category`,
      args: [id, trimmed, safeCategory, admin.id],
    });
    const saved = inserted.rows[0] ?? (await dbClient.execute({
      sql: `SELECT id, category FROM admin_banned_words WHERE word = ?`,
      args: [trimmed],
    })).rows[0];
    const savedId = String(saved?.id ?? "");
    if (!savedId) throw new BadRequestException("저장된 금칙어를 확인할 수 없어요. 다시 시도해 주세요.");
    void logAuditAction(userId, "BANNED_WORD_ADD", "moderation", savedId, { word: trimmed, category: saved.category });
    return { ok: true, id: savedId, word: trimmed };
  }

async deleteBannedWord(userId: string, id: string) {
    await requireAdminUser(userId);
    await ensureAdminSchema();
    await dbClient.execute({
      sql: `DELETE FROM admin_banned_words WHERE id = ?`,
      args: [id],
    });
    void logAuditAction(userId, "BANNED_WORD_DELETE", "moderation", id, {});
    return { ok: true, id };
  }

async testBannedWords(userId: string, text: string) {
    await requireAdminUser(userId);
    const { items } = await this.getBannedWords(userId);
    const words = (items as Array<Record<string, unknown>>).map((i) => String(i.word ?? "")).filter(Boolean);
    const matched = words.filter((w) => text.includes(w));
    return {
      containsBannedWords: matched.length > 0,
      matchedWords: matched,
    };
  }

  async getContentReports(
    userId: string,
    query: { status?: string; limit?: number | string } = {},
  ) {
    await requireAdminUser(userId);
    await ensureAdminSchema();
    const limit = parsePositiveInt(query.limit, 50, 1, 200);
    const requestedStatus = String(query.status ?? "pending").trim();
    const statusFilter = ["pending", "resolved", "dismissed", "all"].includes(
      requestedStatus,
    )
      ? requestedStatus
      : "pending";
    const items: Record<string, unknown>[] = [];

    try {
      let sqlQuery = `SELECT r.id, r."reporterId", u.name AS "reporterName", u.email AS "reporterEmail", r."targetType", r."targetId", r.reason, r.status, r."resolutionNote", r."createdAt" FROM admin_content_reports r LEFT JOIN "user" u ON r."reporterId" = u.id WHERE 1=1`;
      const args: unknown[] = [];
      if (statusFilter !== "all") {
        sqlQuery += ` AND r.status = ?`;
        args.push(statusFilter);
      }
      sqlQuery += ` ORDER BY r."createdAt" DESC LIMIT ${limit}`;
      const result = await dbClient.execute({ sql: sqlQuery, args });
      items.push(...result.rows);
    } catch {
      // The legacy report table is optional in freshly bootstrapped environments.
    }

    try {
      let sqlQuery = `
        SELECT
          r.id,
          r."reporterId",
          reporter.name AS "reporterName",
          reporter.email AS "reporterEmail",
          r."messageId",
          r.reason,
          r.details,
          r.status,
          r."resolutionNote",
          r."evidenceSnapshot",
          r."createdAt"
        FROM public."member_message_report" AS r
        LEFT JOIN public."user" AS reporter ON reporter.id = r."reporterId"
        WHERE 1 = 1
      `;
      const args: unknown[] = [];
      if (statusFilter === "pending") {
        sqlQuery += ` AND r.status IN ('open', 'reviewing')`;
      } else if (statusFilter !== "all") {
        sqlQuery += ` AND r.status = ?`;
        args.push(statusFilter);
      }
      sqlQuery += ` ORDER BY r."createdAt" DESC LIMIT ${limit}`;
      const result = await dbClient.execute({ sql: sqlQuery, args });
      items.push(
        ...result.rows.map((row) => ({
          id: `message:${String(row.id ?? "")}`,
          reporterId: row.reporterId,
          reporterName: row.reporterName,
          reporterEmail: row.reporterEmail,
          targetType: "member_message",
          targetId: row.messageId,
          reason: row.reason,
          details: row.details,
          status:
            row.status === "open" || row.status === "reviewing"
              ? "pending"
              : row.status,
          resolutionNote: row.resolutionNote,
          evidenceSnapshot: row.evidenceSnapshot,
          createdAt: row.createdAt,
        })),
      );
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String(error.code)
          : "";
      if (code !== "42P01") throw error;
    }

    try {
      // 커뮤니티 글 신고(fan_post_report)도 같은 큐에 합류시킨다 — 회원 메시지 신고와
      // 같은 접두사 식별자 방식을 써서 처리(resolve) 경로가 소스를 구분할 수 있게 한다.
      let sqlQuery = `
        SELECT
          r."postId",
          r."userId" AS "reporterId",
          reporter.name AS "reporterName",
          reporter.email AS "reporterEmail",
          p.title AS "postTitle",
          p."targetLabel" AS "postTargetLabel",
          r.reason,
          r.status,
          r."resolutionNote",
          r."createdAt"
        FROM public."fan_post_report" AS r
        LEFT JOIN public."user" AS reporter ON reporter.id = r."userId"
        LEFT JOIN public."fan_post" AS p ON p.id = r."postId"
        WHERE 1 = 1
      `;
      const args: unknown[] = [];
      if (statusFilter !== "all") {
        sqlQuery += ` AND r.status = ?`;
        args.push(statusFilter);
      }
      sqlQuery += ` ORDER BY r."createdAt" DESC LIMIT ${limit}`;
      const result = await dbClient.execute({ sql: sqlQuery, args });
      items.push(
        ...result.rows.map((row) => ({
          id: `fanpost:${String(row.postId ?? "")}:${String(row.reporterId ?? "")}`,
          reporterId: row.reporterId,
          reporterName: row.reporterName,
          reporterEmail: row.reporterEmail,
          targetType: "fan_post",
          targetId: row.postId,
          reason: row.reason,
          details: [row.postTitle, row.postTargetLabel]
            .filter((value) => typeof value === "string" && value.length > 0)
            .join(" · ") || null,
          status: row.status,
          resolutionNote: row.resolutionNote,
          createdAt: row.createdAt,
        })),
      );
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String(error.code)
          : "";
      if (code !== "42P01") throw error;
    }

    items.sort(
      (left, right) =>
        new Date(String(right.createdAt ?? 0)).getTime() -
        new Date(String(left.createdAt ?? 0)).getTime(),
    );
    return { items: items.slice(0, limit) };
  }

  async resolveContentReport(
    userId: string,
    reportId: string,
    action: "resolve" | "dismiss",
    note?: string,
  ) {
    const admin = await requireAdminUser(userId);
    await ensureAdminSchema();
    const status = action === "resolve" ? "resolved" : "dismissed";
    const normalizedNote = String(note ?? "").trim().slice(0, 500);

    if (reportId.startsWith("fanpost:")) {
      // 식별자는 fanpost:<postId>:<reporterId> — 신고의 복합 PK를 그대로 인코딩한다.
      const rest = reportId.slice("fanpost:".length);
      const separator = rest.lastIndexOf(":");
      const postId = separator > 0 ? rest.slice(0, separator) : "";
      const reporterId = separator > 0 ? rest.slice(separator + 1) : "";
      if (!postId || !reporterId) {
        throw new BadRequestException({ error: "신고 식별자가 올바르지 않아요." });
      }
      const result = await dbClient.execute({
        sql: `UPDATE public."fan_post_report"
          SET status = ?, "resolvedBy" = ?, "resolvedAt" = now(), "resolutionNote" = ?
          WHERE "postId" = ? AND "userId" = ? AND status = 'pending'`,
        args: [status, admin.id, normalizedNote, postId, reporterId],
      });
      await requireReportTransition(result.rowsAffected, {
        sql: `SELECT 1 FROM public."fan_post_report" WHERE "postId" = ? AND "userId" = ?`,
        args: [postId, reporterId],
      }, "게시글 신고를 찾을 수 없어요.");
      void logAuditAction(
        userId,
        "FAN_POST_REPORT_RESOLVE",
        "fan_post_report",
        `${postId}:${reporterId}`,
        { status, note: normalizedNote },
      );
      return { ok: true, reportId, status };
    }

    if (reportId.startsWith("message:")) {
      const messageReportId = reportId.slice("message:".length).trim();
      if (!messageReportId) {
        throw new BadRequestException({ error: "신고 식별자가 올바르지 않아요." });
      }
      const result = await dbClient.execute({
        sql: `UPDATE public."member_message_report"
          SET status = ?, "reviewedBy" = ?, "reviewedAt" = now(), "resolutionNote" = ?
          WHERE id = ? AND status IN ('open', 'reviewing')`,
        args: [status, admin.id, normalizedNote, messageReportId],
      });
      await requireReportTransition(result.rowsAffected, {
        sql: `SELECT 1 FROM public."member_message_report" WHERE id = ?`,
        args: [messageReportId],
      }, "메시지 신고를 찾을 수 없어요.");
      void logAuditAction(
        userId,
        "MESSAGE_REPORT_RESOLVE",
        "message_report",
        messageReportId,
        { status, note: normalizedNote },
      );
      return { ok: true, reportId, status };
    }

    const result = await dbClient.execute({
      sql: `UPDATE admin_content_reports
        SET status = ?, "resolvedBy" = ?, "resolvedAt" = now(), "resolutionNote" = ?
        WHERE id = ? AND status = 'pending'`,
      args: [status, admin.id, normalizedNote, reportId],
    });
    await requireReportTransition(result.rowsAffected, {
      sql: `SELECT 1 FROM admin_content_reports WHERE id = ?`,
      args: [reportId],
    }, "콘텐츠 신고를 찾을 수 없습니다.");
    void logAuditAction(userId, "CONTENT_REPORT_RESOLVE", "report", reportId, {
      status,
      note: normalizedNote,
    });
    return { ok: true, reportId, status };
  }
}
