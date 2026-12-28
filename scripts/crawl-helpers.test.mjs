import assert from "node:assert/strict";

import { normalizeCrawledStats } from "./crawl-helpers.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("normalizeCrawledStats preserves ratingEstimated when filling missing ratingAvg with 4.2", () => {
  const missingRating = normalizeCrawledStats(
    {
      id: "nw-1",
      slug: "nw-1",
      status: "ongoing",
      stats: { views: 0, ratingAvg: 0 },
    },
    0,
  );
  assert.equal(missingRating.stats.ratingAvg, 4.2);
  assert.equal(missingRating.statsEstimated, true);
  assert.equal(missingRating.ratingEstimated, true);

  const realRatingMissingViews = normalizeCrawledStats(
    {
      id: "nw-2",
      slug: "nw-2",
      status: "ongoing",
      statsEstimated: true,
      ratingEstimated: false,
      stats: { views: 0, ratingAvg: 4.9 },
    },
    1,
  );
  assert.equal(realRatingMissingViews.stats.ratingAvg, 4.9);
  assert.equal(realRatingMissingViews.statsEstimated, true);
  assert.equal(realRatingMissingViews.ratingEstimated, false);
});
