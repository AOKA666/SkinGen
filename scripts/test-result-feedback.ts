// @ts-nocheck — Worker types live in tsconfig.worker.json; this test exercises both ResultFeedback helpers and worker/analytics-events.ts.
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import {
  FEEDBACK_REASONS,
  ResultFeedback,
  buildFeedbackProps,
  buildFeedbackReasonProps,
  resetResultFeedbackForTests,
  safeFeedbackJobId,
} from "../src/components/ResultFeedback.tsx";
import { handleSiteEventPost } from "../worker/analytics-events.ts";
import type { Env } from "../worker/types.ts";

type StoredEvent = {
  id: string;
  name: string;
  path: string;
  props: Record<string, string | number | boolean> | null;
};

function makeFakeEnv() {
  const rows: StoredEvent[] = [];
  const env = {
    DB: {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                if (sql.includes("INSERT INTO shipsite_events")) {
                  rows.push({
                    id: String(args[0]),
                    name: String(args[1]),
                    path: String(args[2]),
                    props: typeof args[3] === "string" ? JSON.parse(args[3]) : null,
                  });
                }
                return { success: true, meta: { changes: 1 } };
              },
            };
          },
        };
      },
    },
  } as unknown as Env;
  return { env, rows };
}

test("safeFeedbackJobId keeps short safe IDs and omits long or unsafe values", () => {
  assert.equal(
    safeFeedbackJobId("550e8400-e29b-41d4-a716-446655440000"),
    "550e8400-e29b-41d4-a716-446655440000",
  );
  assert.equal(safeFeedbackJobId("job_123"), "job_123");
  assert.equal(safeFeedbackJobId("a".repeat(41)), undefined);
  assert.equal(safeFeedbackJobId("alice@example.com"), undefined);
  assert.equal(safeFeedbackJobId("   "), undefined);
  assert.equal(safeFeedbackJobId(null), undefined);
});

test("buildFeedbackProps and buildFeedbackReasonProps produce minimal scalar payloads", () => {
  assert.deepEqual(buildFeedbackProps("up", "550e8400-e29b-41d4-a716-446655440000"), {
    rating: "up",
    moment: "result",
    job_id: "550e8400-e29b-41d4-a716-446655440000",
  });
  assert.deepEqual(buildFeedbackProps("down", "invalid email@example.com"), {
    rating: "down",
    moment: "result",
  });
  assert.deepEqual(buildFeedbackReasonProps("low_detail", "job_42"), {
    rating: "down",
    reason: "low_detail",
    moment: "result",
    job_id: "job_42",
  });
  assert.deepEqual(
    FEEDBACK_REASONS.map((r) => r.id),
    ["not_similar", "low_detail", "colors_off", "other"],
  );
});

test("handleSiteEventPost accepts result_feedback and result_feedback_reason", async () => {
  const { env, rows } = makeFakeEnv();

  const resUp = await handleSiteEventPost(
    new Request("https://skingenerator.site/api/_site/events", {
      method: "POST",
      headers: { "content-type": "application/json", "x-shipsite-qa-visit": "qa-feedback" },
      body: JSON.stringify({
        name: "result_feedback",
        path: "/",
        props: buildFeedbackProps("down", "550e8400-e29b-41d4-a716-446655440000"),
        sid: "",
      }),
    }),
    env,
  );
  assert.equal(resUp.status, 200);

  const resReason = await handleSiteEventPost(
    new Request("https://skingenerator.site/api/_site/events", {
      method: "POST",
      headers: { "content-type": "application/json", "x-shipsite-qa-visit": "qa-feedback" },
      body: JSON.stringify({
        name: "result_feedback_reason",
        path: "/",
        props: buildFeedbackReasonProps("colors_off", "550e8400-e29b-41d4-a716-446655440000"),
        sid: "",
      }),
    }),
    env,
  );
  assert.equal(resReason.status, 200);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, "result_feedback");
  assert.ok(rows[0].id.startsWith("evt_"));
  assert.deepEqual(rows[0].props, {
    rating: "down",
    moment: "result",
    job_id: "550e8400-e29b-41d4-a716-446655440000",
  });
  assert.equal(rows[1].name, "result_feedback_reason");
  assert.ok(rows[1].id.startsWith("evt_"));
  assert.deepEqual(rows[1].props, {
    rating: "down",
    reason: "colors_off",
    moment: "result",
    job_id: "550e8400-e29b-41d4-a716-446655440000",
  });
});

test("ResultFeedback renders compact accessible thumbs-up and thumbs-down controls", () => {
  resetResultFeedbackForTests();
  const html = renderToStaticMarkup(createElement(ResultFeedback, { jobId: "job_render_1" }));
  assert.match(html, /Like this result\?/);
  assert.match(html, /Thumbs up/);
  assert.match(html, /Thumbs down/);
  assert.match(html, /👍/);
  assert.match(html, /👎/);
  assert.equal(html.includes("<textarea"), false);
  assert.equal(html.includes("<input"), false);
});
