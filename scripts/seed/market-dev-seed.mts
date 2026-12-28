/**
 * Creator Market 개발 시드 — 테스트 계정 생성 후 실제 API(signup→login→publish)로
 * 다양한 종류·라이선스·태그의 샘플 리소스를 게시한다.
 *
 * Usage:
 *   TEST_DATABASE_URL="postgresql://.../toonspectrum_market_test" \
 *   TOONSPECTRUM_MARKET_SEED_EMAIL="..." \
 *   TOONSPECTRUM_MARKET_SEED_PASSWORD="..." \
 *   TOONSPECTRUM_MARKET_SEED_NAME="마켓 시드" \
 *   node --import tsx scripts/seed/market-dev-seed.mts --api http://127.0.0.1:4001
 *
 * Manifest-only validation does not require account credentials:
 *   node --import tsx scripts/seed/market-dev-seed.mts --dry-run
 */
import {
  CREATOR_MARKETPLACE_RESOURCE_MAX_PAGE_SIZE,
  CreatorMarketplaceResourceListPageSchema,
  CreatorMarketplaceResourceRecordSchema,
} from "../../apps/web/src/shared/lib/creator-marketplace-resource-contract";
import {
  startIsolatedMarketApi,
  stopIsolatedMarketApi,
  validateIsolatedMarketApiTarget,
} from "../isolated-market-api.mjs";

import {
  assertStudioCompatibleRecord,
  prepareSeeds,
  type PreparedSeed,
} from "./market-dev-seed-catalog";
import {
  inspectOwnedMarketSeed,
  isExactLegacyMarketSeed,
  sameMarketSeedPackageVersion,
} from "./market-dev-seed-integrity";

import type {
  CreatorMarketplaceResourceListPage,
  CreatorMarketplaceResourceRecord,
} from "../../apps/web/src/shared/lib/creator-marketplace-resource-contract";
import type { ChildProcess } from "node:child_process";

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let index = 2; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const value = argv[index + 1]?.startsWith("--") ? "" : (argv[index + 1] ?? "");
    args[key] = value;
  }
  return args;
}

const CSRF_HEADERS = { "x-toonstudio-csrf": "1" } as const;
const TERMINATION_SIGNAL_EXIT_CODE = {
  SIGINT: 130,
  SIGTERM: 143,
} as const;

let receivedTerminationSignal: keyof typeof TERMINATION_SIGNAL_EXIT_CODE | null = null;
let signalCleanupFailed = false;

async function responseBody(response: Response): Promise<{ text: string; json: unknown }> {
  const text = await response.text();
  try {
    return { text, json: JSON.parse(text) as unknown };
  } catch {
    return { text, json: null };
  }
}

async function listOwnedResources(
  api: string,
  cookie: string,
): Promise<CreatorMarketplaceResourceRecord[]> {
  const items: CreatorMarketplaceResourceRecord[] = [];
  const seenIds = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | null = null;

  do {
    const url = new URL(`${api}/api/creator/marketplace/resources/mine`);
    url.searchParams.set("limit", String(CREATOR_MARKETPLACE_RESOURCE_MAX_PAGE_SIZE));
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await fetch(url, { headers: { cookie } });
    const body = await responseBody(response);
    if (!response.ok) {
      throw new Error(`owned resource list failed (${response.status}): ${body.text.slice(0, 300)}`);
    }
    const page: CreatorMarketplaceResourceListPage =
      CreatorMarketplaceResourceListPageSchema.parse(body.json);
    for (const item of page.items) {
      if (!item.isOwner) {
        throw new Error(`/mine returned a resource without owner projection: ${item.id}`);
      }
      if (seenIds.has(item.id)) {
        throw new Error(`/mine pagination repeated resource: ${item.id}`);
      }
      seenIds.add(item.id);
      items.push(item);
    }
    if (!page.hasMore) break;
    if (!page.nextCursor || seenCursors.has(page.nextCursor)) {
      throw new Error("/mine pagination returned a missing or repeated continuation cursor.");
    }
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
  } while (cursor);

  return items;
}

async function removeExactLegacySeeds(
  api: string,
  cookie: string,
  owned: readonly CreatorMarketplaceResourceRecord[],
): Promise<void> {
  const legacyRecords = owned.filter(isExactLegacyMarketSeed);
  for (const record of legacyRecords) {
    const response = await fetch(
      `${api}/api/creator/marketplace/resources/${encodeURIComponent(record.id)}`,
      {
        method: "DELETE",
        headers: { Origin: api, cookie, ...CSRF_HEADERS },
      },
    );
    if (!response.ok) {
      throw new Error(
        `legacy seed cleanup failed (${response.status}): ${(await response.text()).slice(0, 300)}`,
      );
    }
    console.log(`removedLegacy: ${record.packageId}@${record.resourceVersion}`);
  }
}

function verifyExactRecord(
  record: CreatorMarketplaceResourceRecord,
  seed: PreparedSeed,
): void {
  if (!record.isOwner) throw new Error(`${seed.spec.name}: resource is not owned by the seed account.`);
  if (
    !sameMarketSeedPackageVersion(record, seed)
    || record.manifestHash !== seed.manifestHash
  ) {
    throw new Error(`${seed.spec.name}: published record identity does not match the intended manifest.`);
  }
  assertStudioCompatibleRecord(record, seed.spec);
}

function mismatchMessage(
  records: readonly CreatorMarketplaceResourceRecord[],
  seed: PreparedSeed,
): string {
  const conflicts = records.filter((record) => sameMarketSeedPackageVersion(record, seed));
  if (conflicts.length > 0) {
    return `package/version exists with a different manifest hash (expected ${seed.manifestHash}, found ${conflicts.map((record) => record.manifestHash).join(", ")})`;
  }
  return "the conflict was not backed by an exact owned package/version/hash record";
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv);
  for (const key of ["email", "password", "name"] as const) {
    if (Object.hasOwn(args, key)) {
      throw new Error(`--${key} is not accepted; seed account identity must be supplied through environment variables.`);
    }
  }
  const seeds = prepareSeeds();
  if ("dry-run" in args) {
    console.log(`validated ${seeds.length} Studio-compatible, semantically aligned market manifests`);
    return;
  }

  const email = process.env.TOONSPECTRUM_MARKET_SEED_EMAIL?.trim().toLowerCase();
  const password = process.env.TOONSPECTRUM_MARKET_SEED_PASSWORD;
  const name = process.env.TOONSPECTRUM_MARKET_SEED_NAME?.trim() || "마켓 시드";
  if (!email || !password) {
    throw new Error(
      "TOONSPECTRUM_MARKET_SEED_EMAIL and TOONSPECTRUM_MARKET_SEED_PASSWORD are required outside --dry-run.",
    );
  }

  const target = validateIsolatedMarketApiTarget({
    rawApiUrl: args.api ?? "http://127.0.0.1:4001",
    rawDatabaseUrl: process.env.TEST_DATABASE_URL,
  });
  const api = target.apiOrigin;
  let apiProcess: ChildProcess | null = null;
  let apiCleanup: Promise<void> | null = null;
  const cleanupApi = async (): Promise<void> => {
    if (!apiProcess) return;
    apiCleanup ??= stopIsolatedMarketApi(apiProcess);
    await apiCleanup;
  };
  const signalHandlers = new Map<
    keyof typeof TERMINATION_SIGNAL_EXIT_CODE,
    () => void
  >();
  for (const signal of Object.keys(
    TERMINATION_SIGNAL_EXIT_CODE,
  ) as Array<keyof typeof TERMINATION_SIGNAL_EXIT_CODE>) {
    const handler = (): void => {
      if (receivedTerminationSignal) return;
      receivedTerminationSignal = signal;
      void cleanupApi()
        .catch((error: unknown) => {
          signalCleanupFailed = true;
          const message = error instanceof Error ? error.message : "unknown API cleanup failure";
          console.error(`market-dev-seed signal cleanup failed: ${message}`);
          process.exitCode = 1;
        })
        .finally(() => {
          if (!signalCleanupFailed) {
            process.exitCode = TERMINATION_SIGNAL_EXIT_CODE[signal];
          }
        });
    };
    signalHandlers.set(signal, handler);
    process.once(signal, handler);
  }

  try {
    apiProcess = await startIsolatedMarketApi(target, {
      onSpawn(child: ChildProcess) {
        apiProcess = child;
        if (receivedTerminationSignal) {
          throw new Error("The marketplace seed was interrupted during API startup.");
        }
      },
    });
    if (receivedTerminationSignal) return;

    const signup = await fetch(`${api}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: api, ...CSRF_HEADERS },
      body: JSON.stringify({ email, password, name }),
    });
    if (!signup.ok && signup.status !== 409) {
      throw new Error(`signup failed (${signup.status}): ${(await signup.text()).slice(0, 300)}`);
    }

    const login = await fetch(`${api}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: api, ...CSRF_HEADERS },
      body: JSON.stringify({ email, password }),
    });
    if (!login.ok) {
      throw new Error(`login failed (${login.status}): ${(await login.text()).slice(0, 300)}`);
    }
    const setCookie = login.headers.getSetCookie?.() ?? [];
    const cookie = setCookie.map((value) => value.split(";")[0]).join("; ");
    if (!cookie) {
      throw new Error("login returned no session cookie");
    }
    const session = await fetch(`${api}/api/auth/session`, { headers: { cookie } });
    const sessionBody = await responseBody(session);
    const sessionRecord = sessionBody.json && typeof sessionBody.json === "object"
      ? sessionBody.json as { authenticated?: unknown; user?: { email?: unknown } }
      : null;
    if (
      !session.ok
      || sessionRecord?.authenticated !== true
      || sessionRecord.user?.email !== email
    ) {
      throw new Error(`authenticated session verification failed (${session.status})`);
    }
    console.log("session: authenticated seed account verified");

    let published = 0;
    let exactExisting = 0;
    let failed = 0;
    let owned = await listOwnedResources(api, cookie);
    for (const seed of seeds) {
      try {
        const beforePublish = inspectOwnedMarketSeed(owned, seed);
        if (beforePublish.status === "exact") {
          verifyExactRecord(beforePublish.record, seed);
          exactExisting += 1;
          console.log(`exactExisting: ${seed.spec.name}`);
          continue;
        }
        if (beforePublish.status === "duplicate-exact") {
          throw new Error("authenticated /mine returned duplicate exact records");
        }
        if (beforePublish.status === "mismatch") {
          throw new Error(mismatchMessage(owned, seed));
        }

        const response = await fetch(`${api}/api/creator/marketplace/resources`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: api, cookie, ...CSRF_HEADERS },
          body: JSON.stringify(seed.manifest),
        });
        if (response.ok) {
          const body = await responseBody(response);
          const record = CreatorMarketplaceResourceRecordSchema.parse(body.json);
          verifyExactRecord(record, seed);
          owned = [...owned, record];
          published += 1;
          console.log(`published: ${seed.spec.name}`);
          continue;
        }
        if (response.status === 409) {
          // A conflict can also mean the package/version or manifest hash belongs to some other
          // record. Only a complete authenticated /mine walk proving all three identity fields is
          // safe to treat as an idempotent retry.
          owned = await listOwnedResources(api, cookie);
          const afterConflict = inspectOwnedMarketSeed(owned, seed);
          if (afterConflict.status !== "exact") {
            throw new Error(`409 rejected: ${mismatchMessage(owned, seed)}`);
          }
          verifyExactRecord(afterConflict.record, seed);
          exactExisting += 1;
          console.log(`exactExisting (409 verified): ${seed.spec.name}`);
          continue;
        }
        throw new Error(`publish failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : "unknown seed failure";
        console.error(`FAILED: ${seed.spec.name}: ${message}`);
      }
    }

    owned = await listOwnedResources(api, cookie);
    let verified = 0;
    let verificationFailed = 0;
    for (const seed of seeds) {
      try {
        const inspection = inspectOwnedMarketSeed(owned, seed);
        if (inspection.status !== "exact") {
          throw new Error(
            inspection.status === "duplicate-exact"
              ? `expected one exact owned record, found ${inspection.records.length}`
              : mismatchMessage(owned, seed),
          );
        }
        verifyExactRecord(inspection.record, seed);
        verified += 1;
      } catch (error) {
        verificationFailed += 1;
        const message = error instanceof Error ? error.message : "unknown verification failure";
        console.error(`POST-RUN VERIFY FAILED: ${seed.spec.name}: ${message}`);
      }
    }
    if (failed > 0 || verificationFailed > 0) {
      throw new Error(
        `market seed integrity failed: publishFailures=${failed}, verificationFailures=${verificationFailed}`,
      );
    }

    // 현재 세대 11종이 모두 인증된 뒤에만 구세대를 지운다. publish rate-limit, 네트워크
    // 오류 또는 충돌이 생겨도 기존의 완전한 QA 카탈로그를 먼저 훼손하지 않는다.
    await removeExactLegacySeeds(api, cookie, owned);
    owned = await listOwnedResources(api, cookie);
    const remainingLegacy = owned.filter(isExactLegacyMarketSeed);
    if (remainingLegacy.length > 0) {
      throw new Error(`legacy seed cleanup left ${remainingLegacy.length} exact record(s)`);
    }
    console.log(
      `done. published=${published} exactExisting=${exactExisting} verified=${verified}/${seeds.length}`,
    );
  } finally {
    for (const [signal, handler] of signalHandlers) {
      process.removeListener(signal, handler);
    }
    await cleanupApi();
    if (receivedTerminationSignal && !signalCleanupFailed) {
      process.exitCode = TERMINATION_SIGNAL_EXIT_CODE[receivedTerminationSignal];
    }
  }
}

await main().catch((error: unknown) => {
  if (receivedTerminationSignal) {
    if (signalCleanupFailed) process.exitCode = 1;
    return;
  }
  const message = error instanceof Error ? error.message : "unknown market seed failure";
  console.error(`market-dev-seed failed: ${message}`);
  process.exitCode = 1;
});
