/**
 * Recover generate jobs left `running` when the isolate is killed before `catch` can run.
 * Must be longer than `COMPAT_REQUEST_TIMEOUT_MS` (180s) so a live gateway call is not
 * marked failed while it is still in flight. 240s is 180s plus a 60s slack.
 * Only `running` generate rows older than this threshold that still have **no** persisted
 * model raw may be stale-failed; entitlement_charged is left unchanged on that path.
 */
export const STALE_RUNNING_GENERATE_MS = 240_000;
export const STALE_RUNNING_GENERATE_MESSAGE = "This generate did not finish. You can try again.";
