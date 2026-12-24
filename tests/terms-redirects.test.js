const assert = require("node:assert/strict");
const test = require("node:test");
const config = require("../vercel.json");

test("legacy Terms links redirect into the React router's app base", () => {
  for (const source of ["/terms", "/terms.html"]) {
    assert.deepEqual(config.redirects?.find((rule) => rule.source === source), {
      source,
      destination: "/app/terms",
      permanent: true,
    });
    assert.ok(!config.rewrites.some((rule) => rule.source === source));
  }
});
