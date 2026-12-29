-- Read-only. Rolling seven days, displayed in China Standard Time.
SELECT date(occurred_at,'+8 hours') AS day_cn, json_extract(props,'$.stage') AS stage,
       count(*) AS checks,
       sum(name='safety_check_failed') AS technical_failures,
       round(100.0*sum(name='safety_check_failed')/count(*),2) AS failure_pct,
       sum(name='safety_check_blocked') AS blocked,
       sum(name='safety_check_review') AS needs_review
FROM shipsite_events
WHERE occurred_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')
  AND id GLOB 'evs_*' AND name IN ('safety_check_passed','safety_check_failed','safety_check_blocked','safety_check_review')
GROUP BY day_cn, stage ORDER BY day_cn DESC, technical_failures DESC;

SELECT json_extract(props,'$.stage') AS stage, json_extract(props,'$.reason') AS reason,
       count(*) AS failures, datetime(max(occurred_at),'+8 hours') AS latest_cn
FROM shipsite_events
WHERE occurred_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')
  AND id GLOB 'evs_*' AND name='safety_check_failed'
GROUP BY stage, reason ORDER BY failures DESC;

SELECT datetime(occurred_at,'+8 hours') AS time_cn, json_extract(props,'$.stage') AS stage,
       json_extract(props,'$.reason') AS reason, json_extract(props,'$.job_id') AS job_id
FROM shipsite_events WHERE id GLOB 'evs_*' AND name='safety_check_failed'
ORDER BY occurred_at DESC LIMIT 20;
