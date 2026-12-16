// The Photoshop panel runs from a local extension, not the Studio website.
// Only a random campaign key links the impression and its outcome.
const actions = new Set(["view", "download", "try", "later", "close"]);
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const reply = (status) => new Response(null, { status, headers });

export async function recordPromo(request, env) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== "null" && !/^(file|uxp|plugin):\/\//i.test(origin)) return reply(403);
  if (request.method === "OPTIONS") return reply(204);
  if (request.method !== "POST") return reply(405);
  if (env.PROMO_LIMIT) {
    const { success } = await env.PROMO_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
    if (!success) return reply(429);
  }
  if (Number(request.headers.get("Content-Length")) > 256) return reply(413);
  const body = await request.text();
  if (body.length > 256) return reply(413);
  let data;
  try { data = JSON.parse(body); } catch { return reply(400); }
  if (!data || !Number.isInteger(data.campaign) || data.campaign < 1 || data.campaign > 2147483647
      || !["B", "D"].includes(data.variant) || ![1, 2].includes(data.round)
      || typeof data.token !== "string" || !/^[0-9a-f]{32}$/.test(data.token)
      || !actions.has(data.action)) return reply(400);

  // A click implies an impression. Accept either order, even after a retry.
  await env.DB.prepare(
    "INSERT INTO studio_promo (campaign, token, round, variant, action) VALUES (?, ?, ?, ?, ?) "
    + "ON CONFLICT (campaign, token, round) DO UPDATE SET action = excluded.action "
    + "WHERE studio_promo.variant = excluded.variant AND studio_promo.action = 'view' AND excluded.action <> 'view'",
  ).bind(data.campaign, data.token, data.round, data.variant, data.action).run();
  return reply(204);
}
