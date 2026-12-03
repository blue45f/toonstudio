/**
 * education-lti.store.memory.ts — 교육 LTI 1.3 테스트용 인메모리 저장소.
 * 운영 코드에서는 education-lti.store.ts의 Drizzle/Postgres 구현을 쓰고,
 * 테스트는 이 파일의 인메모리 구현을 쓴다. 두 구현 모두
 * EducationLtiStore 인터페이스를 만족한다.
 */
import type {
  EducationLtiContextRecord,
  EducationLtiLaunchRecord,
  EducationLtiPlatformRecord,
  EducationLtiResourceLinkRecord,
  EducationLtiStore,
  EducationLtiUserRecord,
  LtiStamped,
} from "./education-lti.store";

export class InMemoryEducationLtiStore implements EducationLtiStore {
  private platforms = new Map<string, EducationLtiPlatformRecord>();
  private contexts = new Map<string, EducationLtiContextRecord>();
  private resourceLinks = new Map<string, EducationLtiResourceLinkRecord>();
  private launches = new Map<string, EducationLtiLaunchRecord>();
  private users = new Map<string, EducationLtiUserRecord>();
  private accountLinks = new Map<string, string>();

  async createPlatform(record: LtiStamped<EducationLtiPlatformRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.platforms.set(row.id, row);
    return row;
  }

  async getPlatform(id: string) {
    return this.platforms.get(id) ?? null;
  }

  async getPlatformByIdentity(issuer: string, clientId: string, deploymentId: string) {
    return (
      [...this.platforms.values()].find(
        (row) => row.issuer === issuer && row.clientId === clientId && row.deploymentId === deploymentId,
      ) ?? null
    );
  }

  async listPlatformsByInstitution(institutionId: string) {
    return [...this.platforms.values()]
      .filter((row) => row.institutionId === institutionId)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf());
  }

  async deletePlatform(id: string) {
    return this.platforms.delete(id);
  }

  async findContext(platformId: string, contextId: string) {
    return (
      [...this.contexts.values()].find(
        (row) => row.platformId === platformId && row.contextId === contextId,
      ) ?? null
    );
  }

  async createContext(record: LtiStamped<EducationLtiContextRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.contexts.set(row.id, row);
    return row;
  }

  async findResourceLink(platformId: string, resourceLinkId: string) {
    return (
      [...this.resourceLinks.values()].find(
        (row) => row.platformId === platformId && row.resourceLinkId === resourceLinkId,
      ) ?? null
    );
  }

  async findResourceLinkByAssignment(assignmentId: string) {
    return (
      [...this.resourceLinks.values()].find((row) => row.assignmentId === assignmentId) ?? null
    );
  }

  async createResourceLink(record: LtiStamped<EducationLtiResourceLinkRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.resourceLinks.set(row.id, row);
    return row;
  }

  async updateResourceLink(id: string, patch: Partial<EducationLtiResourceLinkRecord>) {
    const existing = this.resourceLinks.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.resourceLinks.set(id, updated);
    return updated;
  }

  async createLaunch(record: Omit<EducationLtiLaunchRecord, "createdAt"> & { id: string }) {
    const row = { ...record, createdAt: new Date() };
    this.launches.set(row.id, row);
    return row;
  }

  async getLaunch(id: string) {
    return this.launches.get(id) ?? null;
  }

  async findLatestLaunchByUserResourceLink(platformId: string, userId: string, resourceLinkId: string) {
    return (
      [...this.launches.values()]
        .filter(
          (row) =>
            row.platformId === platformId && row.userId === userId && row.resourceLinkId === resourceLinkId,
        )
        .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf())[0] ?? null
    );
  }

  async findUserByEmail(email: string) {
    return [...this.users.values()].find((row) => row.email === email) ?? null;
  }

  async getUser(id: string) {
    return this.users.get(id) ?? null;
  }

  async createUser(record: { id: string; name: string; email: string; image: string | null; avatar: string }) {
    const row: EducationLtiUserRecord = {
      id: record.id,
      name: record.name,
      email: record.email,
      status: "active",
      sessionVersion: 1,
    };
    this.users.set(row.id, row);
    return row;
  }

  async findAccountUserId(provider: string, providerAccountId: string) {
    return this.accountLinks.get(`${provider}:${providerAccountId}`) ?? null;
  }

  async createAccountLink(userId: string, provider: string, providerAccountId: string) {
    this.accountLinks.set(`${provider}:${providerAccountId}`, userId);
  }

  async findLtiSubByUserPlatform(userId: string, provider: string) {
    for (const [key, linkedUserId] of this.accountLinks.entries()) {
      if (linkedUserId === userId && key.startsWith(`${provider}:`)) {
        return key.slice(provider.length + 1);
      }
    }
    return null;
  }
}
