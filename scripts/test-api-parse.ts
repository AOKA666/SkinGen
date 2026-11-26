import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, SERVICE_INTERRUPTED_MESSAGE, parse } from "../src/lib/api.ts";

test("parse shows a calm message when the API returns HTML instead of JSON", async () => {
  const html = new Response("<!DOCTYPE html><html><body>error</body></html>", {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
  await assert.rejects(() => parse(html), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.message, SERVICE_INTERRUPTED_MESSAGE);
    assert.equal(err.code, "service_interrupted");
    assert.ok(!err.message.includes("Unexpected token"));
    assert.ok(!err.message.includes("is not valid JSON"));
    return true;
  });
});

test("parse still returns JSON success and API error bodies", async () => {
  const ok = new Response(JSON.stringify({ ok: true, job_id: "x" }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  const data = await parse<{ ok: boolean; job_id: string }>(ok);
  assert.deepEqual(data, { ok: true, job_id: "x" });

  const bad = new Response(JSON.stringify({ ok: false, error: { code: "quota_exceeded", message: "You’ve used this month’s free generations. Paid plans are not available yet." } }), {
    status: 429,
    headers: { "content-type": "application/json" },
  });
  await assert.rejects(() => parse(bad), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.code, "quota_exceeded");
    return true;
  });
});
