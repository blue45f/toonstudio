/**
 * education-lti.store.ts — 교육 LTI 1.3 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 education-lti.store.memory.ts의 인메모리 구현을 쓴다.
 * 교육 저장소(EducationStore)는 반·과제·제출·채점 행을, 이 저장소는
 * LTI 플랫폼·연결·런치 기록과 계정 연결(사용자·account 행)을 맡는다.
 */
import { randomUUID } from "node:crypto";

import { and, desc, eq } from "drizzle-orm";

import { db } from "../../platform/database";
import { accounts, users } from "../../platform/database/schema/auth.schema";
import {
  educationLtiContexts,
  educationLtiLaunches,
  educationLtiPlatforms,
  educationLtiResourceLinks,
  type EducationLtiMessageType,
  type EducationLtiPlatformStatus,
} from "../../platform/database/schema/education.schema";

export interface EducationLtiPlatformRecord {
  readonly id: string;
  readonly institutionId: string;
  readonly name: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly authLoginUrl: string;
  readonly authTokenUrl: string;
  readonly keySetUrl: string;
  readonly deploymentId: string;
  readonly status: EducationLtiPlatformStatus;
  readonly learnerAgeAttestedAt: Date | null;
  readonly learnerAgeAttestedBy: string | null;
  readonly createdBy: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationLtiContextRecord {
  readonly id: string;
  readonly platformId: string;
  readonly contextId: string;
  readonly classId: string;
  readonly title: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationLtiResourceLinkRecord {
  readonly id: string;
  readonly platformId: string;
  readonly resourceLinkId: string;
  readonly assignmentId: string;
  readonly title: string;
  readonly lineitemUrl: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationLtiLaunchRecord {
  readonly id: string;
  readonly platformId: string;
  readonly deploymentId: string;
  readonly messageType: EducationLtiMessageType;
  readonly userId: string;
  readonly ltiSub: string;
  readonly contextId: string | null;
  readonly resourceLinkId: string | null;
  readonly roles: readonly string[];
  readonly lineitemUrl: string | null;
  readonly targetLinkUri: string | null;
  readonly deepLinkReturnUrl: string | null;
  readonly deepLinkData: string | null;
  readonly createdAt: Date;
}

export interface EducationLtiUserRecord {
  readonly id: string;
  readonly name: string | null;
  readonly email: string;
  readonly status: string;
  readonly sessionVersion: number;
}

export type LtiStamped<T> = Omit<T, "createdAt" | "updatedAt"> & { id: string };

/** LTI 계정 연결에 쓰는 account.provider 값. SSO의 `sso:<providerId>`와 같은 모양이다. */
export function ltiAccountProvider(platformId: string): string {
  return `lti:${platformId}`;
}

export interface EducationLtiStore {
  createPlatform(record: LtiStamped<EducationLtiPlatformRecord>): Promise<EducationLtiPlatformRecord>;
  getPlatform(id: string): Promise<EducationLtiPlatformRecord | null>;
  getPlatformByIdentity(
    issuer: string,
    clientId: string,
    deploymentId: string,
  ): Promise<EducationLtiPlatformRecord | null>;
  listPlatformsByInstitution(institutionId: string): Promise<EducationLtiPlatformRecord[]>;
  deletePlatform(id: string): Promise<boolean>;

  findContext(platformId: string, contextId: string): Promise<EducationLtiContextRecord | null>;
  createContext(record: LtiStamped<EducationLtiContextRecord>): Promise<EducationLtiContextRecord>;

  findResourceLink(platformId: string, resourceLinkId: string): Promise<EducationLtiResourceLinkRecord | null>;
  findResourceLinkByAssignment(assignmentId: string): Promise<EducationLtiResourceLinkRecord | null>;
  createResourceLink(record: LtiStamped<EducationLtiResourceLinkRecord>): Promise<EducationLtiResourceLinkRecord>;
  updateResourceLink(
    id: string,
    patch: Partial<EducationLtiResourceLinkRecord>,
  ): Promise<EducationLtiResourceLinkRecord | null>;

  createLaunch(record: Omit<EducationLtiLaunchRecord, "createdAt"> & { id: string }): Promise<EducationLtiLaunchRecord>;
  getLaunch(id: string): Promise<EducationLtiLaunchRecord | null>;
  findLatestLaunchByUserResourceLink(
    platformId: string,
    userId: string,
    resourceLinkId: string,
  ): Promise<EducationLtiLaunchRecord | null>;

  findUserByEmail(email: string): Promise<EducationLtiUserRecord | null>;
  getUser(id: string): Promise<EducationLtiUserRecord | null>;
  createUser(record: {
    id: string;
    name: string;
    email: string;
    image: string | null;
    avatar: string;
    ageConfirmedAt: Date;
    agePolicyVersion: string;
  }): Promise<EducationLtiUserRecord>;
  findAccountUserId(provider: string, providerAccountId: string): Promise<string | null>;
  createAccountLink(userId: string, provider: string, providerAccountId: string): Promise<void>;
  findLtiSubByUserPlatform(userId: string, provider: string): Promise<string | null>;
}

export function createLtiId(): string {
  return randomUUID();
}

export const dbEducationLtiStore: EducationLtiStore = {
  async createPlatform(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationLtiPlatforms)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    return row;
  },

  async getPlatform(id) {
    const [row] = await db.select().from(educationLtiPlatforms).where(eq(educationLtiPlatforms.id, id)).limit(1);
    return row ?? null;
  },

  async getPlatformByIdentity(issuer, clientId, deploymentId) {
    const [row] = await db
      .select()
      .from(educationLtiPlatforms)
      .where(
        and(
          eq(educationLtiPlatforms.issuer, issuer),
          eq(educationLtiPlatforms.clientId, clientId),
          eq(educationLtiPlatforms.deploymentId, deploymentId),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async listPlatformsByInstitution(institutionId) {
    return db
      .select()
      .from(educationLtiPlatforms)
      .where(eq(educationLtiPlatforms.institutionId, institutionId))
      .orderBy(desc(educationLtiPlatforms.createdAt));
  },

  async deletePlatform(id) {
    const deleted = await db.delete(educationLtiPlatforms).where(eq(educationLtiPlatforms.id, id)).returning({ id: educationLtiPlatforms.id });
    return deleted.length > 0;
  },

  async findContext(platformId, contextId) {
    const [row] = await db
      .select()
      .from(educationLtiContexts)
      .where(and(eq(educationLtiContexts.platformId, platformId), eq(educationLtiContexts.contextId, contextId)))
      .limit(1);
    return row ?? null;
  },

  async createContext(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationLtiContexts)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    return row;
  },

  async findResourceLink(platformId, resourceLinkId) {
    const [row] = await db
      .select()
      .from(educationLtiResourceLinks)
      .where(
        and(
          eq(educationLtiResourceLinks.platformId, platformId),
          eq(educationLtiResourceLinks.resourceLinkId, resourceLinkId),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async findResourceLinkByAssignment(assignmentId) {
    const [row] = await db
      .select()
      .from(educationLtiResourceLinks)
      .where(eq(educationLtiResourceLinks.assignmentId, assignmentId))
      .limit(1);
    return row ?? null;
  },

  async createResourceLink(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationLtiResourceLinks)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    return row;
  },

  async updateResourceLink(id, patch) {
    const [row] = await db
      .update(educationLtiResourceLinks)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationLtiResourceLinks.id, id))
      .returning();
    return row ?? null;
  },

  async createLaunch(record) {
    const [row] = await db
      .insert(educationLtiLaunches)
      .values({ ...record, roles: [...record.roles], createdAt: new Date() })
      .returning();
    return row;
  },

  async getLaunch(id) {
    const [row] = await db.select().from(educationLtiLaunches).where(eq(educationLtiLaunches.id, id)).limit(1);
    return row ?? null;
  },

  async findLatestLaunchByUserResourceLink(platformId, userId, resourceLinkId) {
    const [row] = await db
      .select()
      .from(educationLtiLaunches)
      .where(
        and(
          eq(educationLtiLaunches.platformId, platformId),
          eq(educationLtiLaunches.userId, userId),
          eq(educationLtiLaunches.resourceLinkId, resourceLinkId),
        ),
      )
      .orderBy(desc(educationLtiLaunches.createdAt))
      .limit(1);
    return row ?? null;
  },

  async findUserByEmail(email) {
    const [row] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        status: users.status,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (!row || !row.email) return null;
    return { ...row, email: row.email };
  },

  async getUser(id) {
    const [row] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        status: users.status,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!row || !row.email) return null;
    return { ...row, email: row.email };
  },

  async createUser(record) {
    const [row] = await db
      .insert(users)
      .values({
        id: record.id,
        name: record.name,
        email: record.email,
        emailVerified: new Date(),
        image: record.image,
        avatar: record.avatar,
        role: "user",
        status: "active",
        ageConfirmedAt: record.ageConfirmedAt,
        agePolicyVersion: record.agePolicyVersion,
      })
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        status: users.status,
        sessionVersion: users.sessionVersion,
      });
    if (!row || !row.email) throw new Error("LTI 사용자를 만들지 못했어요.");
    return { ...row, email: row.email };
  },

  async findAccountUserId(provider, providerAccountId) {
    const [row] = await db
      .select({ userId: accounts.userId })
      .from(accounts)
      .where(and(eq(accounts.provider, provider), eq(accounts.providerAccountId, providerAccountId)))
      .limit(1);
    return row?.userId ?? null;
  },

  async createAccountLink(userId, provider, providerAccountId) {
    await db
      .insert(accounts)
      .values({ userId, type: "oauth", provider, providerAccountId })
      .onConflictDoNothing();
  },

  async findLtiSubByUserPlatform(userId, provider) {
    const [row] = await db
      .select({ providerAccountId: accounts.providerAccountId })
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.provider, provider)))
      .limit(1);
    return row?.providerAccountId ?? null;
  },
};
