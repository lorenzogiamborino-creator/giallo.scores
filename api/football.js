const MCP_URL = "https://sportapi.ai/mcp";
const PARAMS = {
  get_live_matches: ['league_id'],
  get_matches: ['date','league_id','status'],
  get_match: ['match_id','include'],
  get_standings: ['league_id'],
  get_top_players: ['league_id','category','limit'],
  find_leagues: ['query'],
  find_teams: ['query','limit'],
  get_team: ['team_id','slug','include']
};
const ALLOWED = new Set(Object.keys(PARAMS));
const memoryRate = new Map();
// Shared within a warm server instance; avoids repeated identical requests.
const responseCache = new Map();
const pending = new Map();
const TTL = {get_matches:300000,get_live_matches:50000,get_match:45000,get_standings:300000,get_top_players:300000,find_leagues:3600000,find_teams:3600000,get_team:300000};
const ONE_MINUTE = 60_000;

function send(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(body));
}
function validArgs(tool, args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  if (!Object.keys(args).every(k => PARAMS[tool]?.includes(k))) return false;
  const int = (v) => Number.isSafeInteger(v) && v > 0;
  const str = (v, max=100) => typeof v === "string" && v.length <= max;
  switch (tool) {
    case "get_live_matches": return args.league_id === undefined || int(args.league_id);
    case "get_matches": return (args.date === undefined || (str(args.date, 10) && /^(\d{4}-\d{2}-\d{2}|today|yesterday|tomorrow)$/.test(args.date))) && (args.league_id === undefined || int(args.league_id)) && (args.status === undefined || ["all","live","finished","upcoming"].includes(args.status));
    case "get_match": return int(args.match_id) && (args.include === undefined || (Array.isArray(args.include) && args.include.length <= 2 && args.include.every(x => ["stats","lineups"].includes(x))));
    case "get_standings": case "get_league": return int(args.league_id);
    case "get_top_players": return int(args.league_id) && (args.category === undefined || ["scorers","assists","cards"].includes(args.category)) && (args.limit === undefined || (Number.isInteger(args.limit) && args.limit >= 1 && args.limit <= 50));
    case "find_leagues": return args.query === undefined || str(args.query, 80);
    case "find_teams": case "find_players": return str(args.query, 80) && args.query.trim().length >= 2 && (args.limit === undefined || (Number.isInteger(args.limit) && args.limit >= 1 && args.limit <= 50));
    case "get_head_to_head": return int(args.team1_id) && int(args.team2_id);
    case "get_team": return (args.team_id === undefined || int(args.team_id)) && (args.slug === undefined || str(args.slug, 100)) && (args.team_id !== undefined || args.slug !== undefined) && (args.include === undefined || (Array.isArray(args.include) && args.include.length <= 2 && args.include.every(x => ["squad","trophies"].includes(x))));
    case "get_player": return str(args.slug, 120) && args.slug.length > 0;
    case "get_player_match_stats": return str(args.name, 100) && args.name.trim().length > 0 && int(args.team_id) && (args.shirt_number === undefined || (Number.isInteger(args.shirt_number) && args.shirt_number >= 1 && args.shirt_number <= 99));
    default: return false;
  }
}
async function mcpCall(tool, args, apiKey) {
  const headers = { "Content-Type": "application/json", "Accept": "application/json, text/event-stream", "X-Api-Key": apiKey };
  const post = async (id, method, params={}) => {
    const requestHeaders = { ...headers };
    if (method !== "initialize") requestHeaders["Mcp-Protocol-Version"] = "2025-03-26";
    const response = await fetch(MCP_URL, {
      method: "POST", headers: requestHeaders, signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
    });
    const raw = await response.text();
    let data;
    if (!raw.trim()) data = {};
    else { try { data = JSON.parse(raw); } catch { data = { error: { message: raw.slice(0, 500) } }; } }
    if (!response.ok || data.error) {
      const message = data?.error?.message || data?.message || `SportAPI respondió ${response.status}`;
      const err = new Error(message); err.status = response.status; throw err;
    }
    return data;
  };
  await post(1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "giallo-scores", version: "1.0.0" } });
  const notification = await fetch(MCP_URL, {
    method: "POST", headers: { ...headers, "Mcp-Protocol-Version": "2025-03-26" },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })
  });
  if (!notification.ok) { const error = new Error(`SportAPI respondió ${notification.status} al iniciar MCP`); error.status = notification.status; throw error; }
  const result = await post(2, "tools/call", { name: tool, arguments: args });
  return result.result;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Método no permitido." });
  }
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try { if (new URL(origin).host !== host) return send(res, 403, { error: "Origen no permitido." }); }
    catch { return send(res, 403, { error: "Origen no válido." }); }
  }
  const ip = (req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").toString().split(",")[0].trim();
  const now = Date.now();
  for (const [key, value] of memoryRate) if (now - value.start > ONE_MINUTE) memoryRate.delete(key);
  const record = memoryRate.get(ip) || { start: now, count: 0 };
  if (now - record.start > ONE_MINUTE) { record.start = now; record.count = 0; }
  record.count++;
  memoryRate.set(ip, record);
  if (record.count > 30) { res.setHeader("Retry-After", "60"); return send(res, 429, { error: "Demasiadas consultas en poco tiempo. Esperá un minuto." }); }

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { return send(res, 400, { error: "JSON inválido." }); } }
  if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "Se esperaba un objeto JSON." });
  const size = Buffer.byteLength(JSON.stringify(body));
  if (size > 4096) return send(res, 413, { error: "Los argumentos superan el tamaño permitido." });
  if (!Object.keys(body).every(k => ["tool", "args"].includes(k))) return send(res, 400, { error: "Solicitud inválida." });
  const { tool, args = {} } = body;
  if (typeof tool !== "string" || !ALLOWED.has(tool)) return send(res, 400, { error: "Herramienta no permitida." });
  if (!validArgs(tool, args)) return send(res, 400, { error: "Argumentos inválidos para esta consulta." });
  const apiKey = process.env.SPORTAPI_KEY;
  if (!apiKey) return send(res, 503, { error: "El servicio de datos no está disponible." });
  try {
    const key = `${tool}:${JSON.stringify(args)}`;
    const cached = responseCache.get(key);
    if (cached && cached.expires > Date.now()) return send(res, 200, {ok:true,data:cached.result});
    let request = pending.get(key);
    if (!request) {
      request = mcpCall(tool, args, apiKey);
      pending.set(key, request);
    }
    let result;
    try { result = await request; } finally { if (pending.get(key) === request) pending.delete(key); }
    if (!result?.isError && TTL[tool]) {
      if (responseCache.size >= 500) responseCache.delete(responseCache.keys().next().value);
      responseCache.set(key,{result,expires:Date.now()+TTL[tool]});
    }
    if (result?.isError) {
      const text = (Array.isArray(result.content) ? result.content : []).map(item => String(item?.text || "")).join(" ");
      const limited = /quota|daily.*limit|rate.?limit|request limit/i.test(text);
      const safeMessage = limited ? "Daily request limit reached. Limit resets at midnight UTC." : "No se pudieron obtener los datos en este momento.";
      return send(res, 200, { ok: true, data: { isError: true, content: [{ type: "text", text: safeMessage }] } });
    }
    return send(res, 200, { ok: true, data: result });
  } catch (error) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 502;
    const message = status === 401 ? "El servicio de datos no pudo autenticar la consulta." : status === 429 ? "Se alcanzó el límite de consultas del servicio de datos." : "No se pudo consultar el servicio de datos en este momento.";
    return send(res, status, { error: message });
  }
};
