const rate = new Map();
const MINUTE = 60_000;

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).end();
    return;
  }
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) { res.status(403).end(); return; }
    } catch { res.status(403).end(); return; }
  }
  const id = Number(req.query?.team_id);
  if (!Number.isSafeInteger(id) || id <= 0) { res.status(400).end(); return; }
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  const now = Date.now();
  for (const [address, record] of rate) if (now - record.start >= MINUTE) rate.delete(address);
  const r = rate.get(ip) || { start: now, count: 0 };
  if (now - r.start >= MINUTE) { r.start = now; r.count = 0; }
  r.count++;
  rate.set(ip, r);
  if (r.count > 90) { res.setHeader("Retry-After", "60"); res.status(429).end(); return; }
  const key = process.env.SPORTAPI_KEY;
  if (!key) { res.status(503).end(); return; }
  try {
    const upstream = await fetch(`https://sportapi.ai/api/teams/${id}/logo`, {
      headers: { "X-Api-Key": key }, signal: AbortSignal.timeout(10_000)
    });
    if (!upstream.ok) { res.status(upstream.status === 404 ? 404 : 502).end(); return; }
    const type = (upstream.headers.get("content-type") || "").split(";")[0].toLowerCase();
    if (!["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(type)) { res.status(502).end(); return; }
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (!bytes.length || bytes.length > 1_500_000) { res.status(502).end(); return; }
    res.setHeader("Content-Type", type);
    res.setHeader("Content-Length", String(bytes.length));
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (type === "image/svg+xml") res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.status(200).end(bytes);
  } catch {
    res.status(502).end();
  }
};
