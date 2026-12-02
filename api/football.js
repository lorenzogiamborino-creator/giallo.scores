const MCP_URL = 'https://sportapi.ai/mcp';
const ALLOWED_TOOLS = new Set([
  'get_matches', 'get_live_matches', 'get_match', 'get_standings',
  'get_top_players', 'find_leagues', 'find_teams', 'find_players',
  'get_head_to_head', 'get_league', 'get_team', 'get_player',
  'get_player_match_stats'
]);
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 30;
const requestsByIp = new Map();

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(data));
}

function parseMcpResponse(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch {}
  // Streamable HTTP may return server-sent events; use the last JSON data event.
  const dataLines = text.split(/\r?\n/).filter((line) => line.startsWith('data:'));
  for (let i = dataLines.length - 1; i >= 0; i--) {
    const value = dataLines[i].slice(5).trim();
    try { return JSON.parse(value); } catch {}
  }
  throw new Error('Invalid response from data provider');
}

async function postMcp(body, apiKey, sessionId, protocolVersion) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'X-Api-Key': apiKey
  };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  if (protocolVersion) headers['MCP-Protocol-Version'] = protocolVersion;
  const response = await fetch(MCP_URL, {
    method: 'POST', headers, body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000)
  });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(`SportAPI returned HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return { response, payload: parseMcpResponse(text) };
}

function allowRequest(req, res) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const current = requestsByIp.get(ip);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    requestsByIp.set(ip, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  if (current.count <= MAX_REQUESTS_PER_WINDOW) return true;
  res.setHeader('Retry-After', '60');
  json(res, 429, { error: 'Demasiadas consultas en poco tiempo. Intenta de nuevo en un minuto.' });
  return false;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { error: 'Método no permitido.' });
  }
  if (!allowRequest(req, res)) return;

  const apiKey = process.env.SPORTAPI_KEY;
  if (!apiKey) return json(res, 503, { error: 'Falta configurar SPORTAPI_KEY en las variables de entorno de Vercel.' });

  const { tool } = req.query || {};
  if (typeof tool !== 'string' || !ALLOWED_TOOLS.has(tool)) {
    return json(res, 400, { error: 'Herramienta no permitida.' });
  }

  let args = {};
  try {
    const raw = req.query?.args;
    if (typeof raw === 'string') args = JSON.parse(raw);
    if (!args || Array.isArray(args) || typeof args !== 'object') throw new Error('invalid args');
    if (Object.keys(args).length > 10) throw new Error('too many args');
    for (const [key, value] of Object.entries(args)) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key)) throw new Error('invalid argument name');
      if (!['string', 'number', 'boolean'].includes(typeof value)) throw new Error('invalid argument value');
      if (typeof value === 'string' && value.length > 120) throw new Error('argument too long');
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('invalid number');
    }
  } catch {
    return json(res, 400, { error: 'Parámetros de consulta inválidos.' });
  }

  try {
    const protocolVersion = '2025-03-26';
    const init = await postMcp({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: {
        protocolVersion,
        capabilities: {},
        clientInfo: { name: 'giallo-scores-web', version: '1.0.0' }
      }
    }, apiKey, null, null);

    const sessionId = init.response.headers.get('mcp-session-id');
    const negotiatedVersion = init.payload?.result?.protocolVersion || protocolVersion;
    if (sessionId) {
      await postMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, apiKey, sessionId, negotiatedVersion);
    }
    const call = await postMcp({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: tool, arguments: args }
    }, apiKey, sessionId, negotiatedVersion);

    if (call.payload?.error) {
      console.error('SportAPI tool error:', call.payload.error.code, call.payload.error.message);
      return json(res, 502, { error: 'SportAPI no pudo completar la consulta. Verifica los parámetros y el plan de cobertura.' });
    }
    if (call.payload?.result?.isError) {
      return json(res, 502, { error: 'SportAPI informó un error al consultar esos datos.' });
    }
    return json(res, 200, { tool, result: call.payload?.result ?? call.payload });
  } catch (error) {
    console.error('SportAPI request failed:', error?.status || error?.name || 'unknown');
    const status = error?.status === 401 || error?.status === 403 ? 502 : 502;
    const message = error?.status === 401 || error?.status === 403
      ? 'SportAPI rechazó la credencial. Revisa SPORTAPI_KEY en Vercel.'
      : 'No se pudo consultar SportAPI. Revisa la conexión y los registros de la función en Vercel.';
    return json(res, status, { error: message });
  }
}
