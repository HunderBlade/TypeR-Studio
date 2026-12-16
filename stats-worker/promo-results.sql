-- Each installation contributes once, including a download on the reminder.
WITH participants AS (
  SELECT campaign, variant, token,
    COUNT(*) AS displays,
    MAX(action = 'download') AS downloaded,
    MAX(action = 'try') AS tried,
    SUM(action = 'later') AS postponed,
    SUM(action = 'close') AS closed
  FROM studio_promo
  GROUP BY campaign, variant, token
)
SELECT campaign, variant, COUNT(*) AS installations, SUM(displays) AS impressions,
  SUM(downloaded) AS download_clicks,
  ROUND(100.0 * SUM(downloaded) / COUNT(*), 2) AS download_ctr_pct,
  SUM(tried) AS try_clicks, SUM(postponed) AS later_clicks, SUM(closed) AS closes
FROM participants
GROUP BY campaign, variant
ORDER BY campaign DESC, variant;
