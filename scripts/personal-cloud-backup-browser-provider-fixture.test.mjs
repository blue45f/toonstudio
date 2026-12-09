import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

import {
  CLOUD_FIXTURE_TOKEN,
  createCloudProviderFixture,
  extractDriveQueryName,
  extractDriveQueryParent,
} from "./personal-cloud-backup-browser-provider-fixture.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("Google Drive 검색 쿼리에서 이스케이프된 이름과 부모 폴더 ID를 정확히 추출한다", () => {
  const folderQuery =
    "name='ToonStudio\\'s \\\\ Backup' and mimeType='application/vnd.google-apps.folder' and trashed=false and 'folder-parent\\'1' in parents";
  assert.equal(extractDriveQueryName(folderQuery), "ToonStudio's \\ Backup");
  assert.equal(extractDriveQueryParent(folderQuery), "folder-parent'1");
  assert.equal(extractDriveQueryName("trashed=false"), undefined);
  assert.equal(extractDriveQueryName("name='unterminated"), undefined);
  assert.equal(extractDriveQueryParent("name='only-name'"), undefined);
});

test("닫히지 않은 따옴표와 반복 이스케이프 문자열에서도 지수 역추적 없이 선형 시간에 종료한다", async () => {
  const adversarial = `name='${"\\&".repeat(50_000)}`;
  const start = performance.now();
  assert.equal(extractDriveQueryName(adversarial), undefined);
  assert.equal(extractDriveQueryParent(adversarial), undefined);
  assert.ok(performance.now() - start < 250);

  const report = { requests: [], transfers: [], chunks: [], published: [] };
  const fixture = createCloudProviderFixture("google-drive", report);
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", adversarial);
  const response = await fixture.handle({
    url: () => url.href,
    method: () => "GET",
    headers: () => ({ authorization: `Bearer ${CLOUD_FIXTURE_TOKEN}` }),
    postDataBuffer: () => null,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body), { files: [], incompleteSearch: false });
});
