import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { getPersonalCloudAccessToken, type PersonalCloudProviderId } from "../save-first/personal-cloud-client";
import { cloudBackupHash, type BackupRemoteFile } from "../save-first/personal-cloud-backup-model";
import { createPersonalCloudBackupRemote } from "../save-first/personal-cloud-backup-remote";
import { comicHistoryBackup, readComicHistoryBackup, type ComicResult } from "./comic-image-history";

export type ComicCloudAccount = {
  readonly provider: PersonalCloudProviderId;
  readonly accountId: string;
  readonly accountLabel: string;
};

const folder = "comic-images";
const maxArchiveBytes = 40 * 1024 * 1024 + 128;
const invalid = () => new Error("이미지 기록의 계정이나 파일을 확인할 수 없어요.");

/** 인증 정보는 요청 안에서만 사용한다. 화면에는 연결된 저장소 계정 정보만 돌려준다. */
function operation(signal: AbortSignal, active: () => boolean, ownerId?: string) {
  const auth = captureStudioComicAuthScope();
  const current = () => !!auth.userId && (ownerId === undefined || ownerId === auth.userId)
    && !signal.aborted && active() && studioComicAuthScopeIsCurrent(auth);
  function check() {
    signal.throwIfAborted();
    if (!current()) throw invalid();
  }
  async function connect(provider: PersonalCloudProviderId, expected?: string) {
    check();
    const credential = await getPersonalCloudAccessToken(provider);
    check();
    const remote = await createPersonalCloudBackupRemote(provider, credential, { signal, isCurrent: current });
    check();
    if (remote.provider !== provider || !remote.accountId || (expected !== undefined && remote.accountId !== expected)) throw invalid();
    return remote;
  }
  check();
  return { connect, check };
}

export async function inspectComicCloud(
  provider: PersonalCloudProviderId, signal: AbortSignal, active: () => boolean,
): Promise<ComicCloudAccount> {
  const { accountId, accountLabel } = await operation(signal, active).connect(provider);
  return { provider, accountId, accountLabel };
}

/** 원격 파일명에는 복원 코드와 계정 식별자를 직접 넣지 않는다. 코드는 암호화 키가 아니다. */
async function keyFor(account: ComicCloudAccount, ownerId: string, kind: "code" | "name", hash: string, signal: AbortSignal) {
  const scope = ["comic-history-v1", kind, ownerId, account.provider, account.accountId, hash];
  return (await cloudBackupHash(new Blob([JSON.stringify(scope)]), signal)).slice("sha256:".length);
}

async function transfer(
  account: ComicCloudAccount, ownerId: string, input: string | ComicResult[], signal: AbortSignal, active: () => boolean,
) {
  const { check, connect } = operation(signal, active, ownerId);
  const archive = typeof input === "string" ? null : comicHistoryBackup(input);
  const code = archive
    ? await keyFor(account, ownerId, "code", await cloudBackupHash(archive, signal), signal)
    : String(input).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(code)) throw invalid();
  const name = "history-" + await keyFor(account, ownerId, "name", code, signal) + ".toonstudio-comic-images";
  const remote = await connect(account.provider, account.accountId);
  let file: BackupRemoteFile | null = await remote.find(folder, name);
  check();
  if (!file && archive) {
    try {
      file = await remote.upload(folder, name, archive);
    } catch (error) {
      check();
      // 응답 유실이나 동시 저장 때도 쓰기를 반복하지 않고 이미 저장된 바이트를 검증한다.
      file = await remote.find(folder, name);
      if (!file) throw error;
    }
  }
  check();
  if (!file || file.name !== name || file.bytes < 1 || file.bytes > maxArchiveBytes
    || (archive && file.bytes !== archive.size)) throw invalid();
  const copy = await remote.download(file, maxArchiveBytes);
  check();
  if (copy.size !== file.bytes || await keyFor(account, ownerId, "code", await cloudBackupHash(copy, signal), signal) !== code) {
    throw invalid();
  }
  check();
  const images = await readComicHistoryBackup(copy, signal);
  check();
  await connect(account.provider, account.accountId);
  check();
  return { images, code };
}

export async function storeComicCloud(
  account: ComicCloudAccount, ownerId: string, history: ComicResult[], signal: AbortSignal, active: () => boolean,
): Promise<string> {
  return (await transfer(account, ownerId, history, signal, active)).code;
}

export async function loadComicCloud(
  account: ComicCloudAccount, ownerId: string, code: string, signal: AbortSignal, active: () => boolean,
): Promise<ComicResult[]> {
  return (await transfer(account, ownerId, code, signal, active)).images;
}
