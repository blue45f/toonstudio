import { BadRequestException, Injectable } from "@nestjs/common";
import { and, desc, eq, getTableColumns, sql, type SQL } from "drizzle-orm";

import {
  creatorCampaigns,
  db,
  monetizationPlans,
  revenueLedger,
  users,
} from "../../platform/database";

import {
  type CampaignPayload,
  type CampaignQuery,
  type CampaignResponseRow,
  ensureAdminSchema,
  ensureCampaignPlanExists,
  ensureCreatorExists,
  escapeLike,
  logAuditAction,
  parseCampaignPayload,
  parseCampaignQuery,
  parseString,
  requireAdminUser,
  toNumber,
} from "./admin-types";

function campaignRaisedAmountCents() {
  const total = db
    .select({ amount: sql`coalesce(sum(${revenueLedger.amountCents}), 0)` })
    .from(revenueLedger)
    .where(and(
      eq(revenueLedger.campaignId, creatorCampaigns.id),
      eq(revenueLedger.status, "paid"),
      eq(revenueLedger.currency, "KRW"),
    ));
  // Keep the correlated query nested so RETURNING cannot strip the outer
  // campaign qualifier. Summing before the display joins also avoids fan-out.
  return sql<number>`(${total})`.mapWith(Number);
}

@Injectable()
export class AdminCampaignsService {
  async getCampaigns(userId: string, query: CampaignQuery = {}) {
    await ensureAdminSchema();
    await requireAdminUser(userId);

    const parsed = parseCampaignQuery(query);
    const baseSelect = db
      .select({
        id: creatorCampaigns.id,
        creatorId: creatorCampaigns.creatorId,
        titleId: creatorCampaigns.titleId,
        planId: creatorCampaigns.planId,
        title: creatorCampaigns.title,
        description: creatorCampaigns.description,
        targetAmountCents: creatorCampaigns.targetAmountCents,
        raisedAmountCents: campaignRaisedAmountCents(),
        isActive: creatorCampaigns.isActive,
        startsAt: creatorCampaigns.startsAt,
        endsAt: creatorCampaigns.endsAt,
        createdAt: creatorCampaigns.createdAt,
        updatedAt: creatorCampaigns.updatedAt,
        creatorName: users.name,
        creatorEmail: users.email,
        planName: monetizationPlans.name,
        planCode: monetizationPlans.code,
      })
      .from(creatorCampaigns)
      .leftJoin(users, eq(users.id, creatorCampaigns.creatorId))
      .leftJoin(
        monetizationPlans,
        eq(monetizationPlans.id, creatorCampaigns.planId),
      );

    const conditions: SQL[] = [];
    if (parsed.creatorId) {
      conditions.push(eq(creatorCampaigns.creatorId, parsed.creatorId));
    }
    if (parsed.isActive !== null) {
      conditions.push(eq(creatorCampaigns.isActive, parsed.isActive));
    }
    if (parsed.title) {
      conditions.push(
        sql`lower(${creatorCampaigns.title}) like ${`%${escapeLike(parsed.title.toLowerCase())}%`}`,
      );
    }

    const rows = conditions.length
      ? await baseSelect
          .where(and(...conditions))
          .orderBy(desc(creatorCampaigns.updatedAt))
      : await baseSelect.orderBy(desc(creatorCampaigns.updatedAt));

    return {
      items: rows.map((row: CampaignResponseRow) => ({
        ...row,
        creatorId: String(row.creatorId),
        titleId: row.titleId ?? null,
        planId: row.planId ?? null,
        description: String(row.description ?? ""),
        targetAmountCents: toNumber(row.targetAmountCents),
        raisedAmountCents: toNumber(row.raisedAmountCents),
        isActive: Boolean(row.isActive),
        startsAt: row.startsAt ? String(row.startsAt) : null,
        endsAt: row.endsAt ? String(row.endsAt) : null,
        createdAt: String(row.createdAt),
        updatedAt: String(row.updatedAt),
        creatorName: row.creatorName ?? null,
        creatorEmail: row.creatorEmail ?? null,
        planName: row.planName ?? null,
        planCode: row.planCode ?? null,
      })),
      currency: "KRW",
    };
  }

  async upsertCampaign(userId: string, payload: CampaignPayload) {
    await ensureAdminSchema();
    await requireAdminUser(userId);
    // Raised funds are ledger-derived. Ignore any legacy/admin caller attempting
    // to submit an aggregate directly; new campaigns always begin at zero.
    const parsed = parseCampaignPayload({
      ...payload,
      raisedAmountCents: 0,
    });

    const checks: Promise<void>[] = [ensureCreatorExists(parsed.creatorId)];
    if (parsed.planId) checks.push(ensureCampaignPlanExists(parsed.planId));
    await Promise.all(checks);

    if (parsed.id) {
      const [existing] = await db
        .select({ id: creatorCampaigns.id })
        .from(creatorCampaigns)
        .where(eq(creatorCampaigns.id, parsed.id))
        .limit(1);
      if (!existing) {
        throw new BadRequestException("수정 대상 캠페인을 찾을 수 없어요.");
      }

      const [updated] = await db
        .update(creatorCampaigns)
        .set({
          creatorId: parsed.creatorId,
          titleId: parsed.titleId,
          planId: parsed.planId,
          title: parsed.title,
          description: parsed.description,
          targetAmountCents: parsed.targetAmountCents,
          isActive: parsed.isActive,
          startsAt: parsed.startsAt,
          endsAt: parsed.endsAt,
          updatedAt: new Date(),
        })
        .where(eq(creatorCampaigns.id, parsed.id))
        .returning({
          ...getTableColumns(creatorCampaigns),
          raisedAmountCents: campaignRaisedAmountCents(),
        });

      await logAuditAction(
        userId,
        "CAMPAIGN_UPDATE",
        "campaign",
        parsed.id,
        {
          creatorId: parsed.creatorId,
          planId: parsed.planId,
          titleId: parsed.titleId,
          title: parsed.title,
          targetAmountCents: parsed.targetAmountCents,
          isActive: parsed.isActive,
        },
      );
      return { ok: true, item: updated ?? null };
    }

    const [inserted] = await db
      .insert(creatorCampaigns)
      .values({
        creatorId: parsed.creatorId,
        titleId: parsed.titleId,
        planId: parsed.planId,
        title: parsed.title,
        description: parsed.description,
        targetAmountCents: parsed.targetAmountCents,
        raisedAmountCents: 0,
        isActive: parsed.isActive,
        startsAt: parsed.startsAt,
        endsAt: parsed.endsAt,
      })
      .returning({
        ...getTableColumns(creatorCampaigns),
        raisedAmountCents: campaignRaisedAmountCents(),
      });

    if (inserted) {
      await logAuditAction(
        userId,
        "CAMPAIGN_CREATE",
        "campaign",
        inserted.id,
        {
          creatorId: parsed.creatorId,
          planId: parsed.planId,
          titleId: parsed.titleId,
          title: parsed.title,
          targetAmountCents: parsed.targetAmountCents,
          isActive: parsed.isActive,
        },
      );
    }
    return { ok: true, item: inserted ?? null };
  }

  async deleteCampaign(userId: string, campaignId: string) {
    await ensureAdminSchema();
    await requireAdminUser(userId);
    const id = parseString(campaignId, "", 64);
    if (!id) throw new BadRequestException("캠페인 id가 필요해요.");

    // `revenue_ledger.campaignId` FK가 `ON DELETE SET NULL`이라 잠금 없는 조회·삭제 사이
    // 동시 후원이 끼어들면 연결 이력이 끊길 수 있어 행 잠금(`FOR UPDATE`)과 조건부 삭제로 직렬화한다.
    const deleted = await db.transaction(async (tx) => {
      const [campaign] = await tx
        .select({ id: creatorCampaigns.id })
        .from(creatorCampaigns)
        .where(eq(creatorCampaigns.id, id))
        .for("update");
      if (!campaign?.id) {
        throw new BadRequestException("삭제할 캠페인을 찾을 수 없어요.");
      }

      const [linkedRevenue] = await tx
        .select({ id: revenueLedger.id })
        .from(revenueLedger)
        .where(eq(revenueLedger.campaignId, id))
        .limit(1);
      if (linkedRevenue) {
        throw new BadRequestException(
          "후원 거래가 연결된 캠페인은 삭제할 수 없어요. 비활성화해 주세요.",
        );
      }

      const [removed] = await tx
        .delete(creatorCampaigns)
        .where(and(
          eq(creatorCampaigns.id, id),
          sql`not exists (select 1 from ${revenueLedger} where ${eq(revenueLedger.campaignId, creatorCampaigns.id)})`,
        ))
        .returning({ id: creatorCampaigns.id });
      if (!removed?.id) {
        throw new BadRequestException(
          "후원 거래가 연결된 캠페인은 삭제할 수 없어요. 비활성화해 주세요.",
        );
      }
      return removed;
    });

    await logAuditAction(userId, "CAMPAIGN_DELETE", "campaign", id, {});
    return { ok: true, deletedId: deleted.id };
  }
}
