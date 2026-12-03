const ORIGIN = "https://gialloscores.vercel.app";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REASONS = new Set(["abuse", "discrimination", "spam", "personal_data", "other"]);

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}
function config() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const anon = process.env.SUPABASE_ANON_KEY || "";
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) || !anon || !service) return null;
  return { url, anon, service };
}
function bodyOf(req) {
  if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
    try { if (Buffer.byteLength(JSON.stringify(req.body)) > 8192) return null; } catch { return null; }
    return req.body;
  }
  if (typeof req.body === "string") {
    if (Buffer.byteLength(req.body) > 8192) return null;
    try { const value = JSON.parse(req.body); return value && typeof value === "object" && !Array.isArray(value) ? value : null; }
    catch { return null; }
  }
  return null;
}
function adminAal(token) {
  try {
    const part = token.split(".")[1];
    const claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return claims.aal === "aal2";
  } catch { return false; }
}

module.exports = async function chat(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Método no permitido." });
  const origin = req.headers.origin;
  if (origin !== ORIGIN && !(process.env.VERCEL_URL && origin === `https://${process.env.VERCEL_URL}`))
    return send(res, 403, { error: "Origen no autorizado." });
  if (process.env.CHAT_ENABLED !== "true") return send(res, 503, { error: "El chat está en preparación y todavía no está disponible." });
  const cfg = config();
  if (!cfg) return send(res, 503, { error: "El chat está en preparación y todavía no está disponible." });

  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || token.length > 8192) return send(res, 401, { error: "Iniciá sesión para usar el chat." });
  const userResponse = await fetch(`${cfg.url}/auth/v1/user`, {
    headers: { apikey: cfg.anon, Authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (!userResponse?.ok) return send(res, 401, { error: "La sesión no es válida o venció." });
  const user = await userResponse.json().catch(() => null);
  if (!UUID.test(String(user?.id || ""))) return send(res, 401, { error: "La sesión no es válida." });

  const input = bodyOf(req);
  if (!input || !["send", "report", "queue", "moderate"].includes(input.action))
    return send(res, 400, { error: "Solicitud inválida." });

  const isModerator = ["admin", "chat_moderator"].includes(user.app_metadata?.role);
  const tokenHasAal2 = adminAal(token);
  async function db(path, options = {}) {
    const response = await fetch(`${cfg.url}/rest/v1/${path}`, {
      method: options.method || "GET",
      headers: {
        apikey: cfg.service,
        Authorization: `Bearer ${cfg.service}`,
        "Content-Type": "application/json",
        Prefer: options.prefer || "return=representation",
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    if (!response.ok) {
      const err = new Error("Database request failed");
      err.status = response.status;
      throw err;
    }
    return data;
  }
  function adminGate() {
    if (!isModerator || !tokenHasAal2) {
      const err = new Error(!isModerator ? "Acción exclusiva de moderación." : "Activá la verificación en dos pasos para moderar.");
      err.status = 403;
      throw err;
    }
  }
  try {
    if (input.action === "send") {
      const roomId = typeof input.room_id === "string" ? input.room_id.trim() : "";
      const text = typeof input.body === "string" ? input.body.trim() : "";
      if (!roomId || roomId.length > 80 || !text || text.length > 500 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text))
        return send(res, 400, { error: "El mensaje debe tener entre 1 y 500 caracteres." });
      const rooms = await db(`chat_rooms?select=id&id=eq.${encodeURIComponent(roomId)}&limit=1`);
      if (!Array.isArray(rooms) || !rooms.length) return send(res, 404, { error: "La sala no está habilitada." });
      const statuses = await db(`chat_user_status?select=suspended_until,permanently_banned&user_id=eq.${user.id}&limit=1`);
      const status = statuses?.[0];
      if (status?.permanently_banned || (status?.suspended_until && Date.parse(status.suspended_until) > Date.now()))
        return send(res, 403, { error: "Tu cuenta no puede enviar mensajes por ahora." });
      const slots = await db("rpc/consume_chat_message_slot", { method: "POST", body: { p_user_id: user.id }, prefer: "return=representation" });
      if (slots !== true && !(Array.isArray(slots) && slots[0] === true)) return send(res, 429, { error: "Esperá un momento antes de volver a escribir." });
      const rows = await db("chat_messages", { method: "POST", body: { room_id: roomId, user_id: user.id, body: text, moderation_state: "pending" } });
      return send(res, 201, { message: "Tu mensaje quedó en revisión antes de publicarse.", id: rows?.[0]?.id || null, moderation_state: "pending" });
    }

    if (input.action === "report") {
      const messageId = String(input.message_id || "");
      const reason = String(input.reason || "");
      const details = typeof input.details === "string" ? input.details.trim() : null;
      if (!UUID.test(messageId) || !REASONS.has(reason) || (details && details.length > 500))
        return send(res, 400, { error: "Revisá el motivo del reporte." });
      const messages = await db(`chat_messages?select=id,user_id&id=eq.${messageId}&limit=1`);
      if (!messages?.length) return send(res, 404, { error: "No encontré ese mensaje." });
      if (messages[0].user_id === user.id) return send(res, 400, { error: "No podés reportar tu propio mensaje." });
      const slots = await db("rpc/consume_chat_message_slot", { method: "POST", body: { p_user_id: user.id }, prefer: "return=representation" });
      if (slots !== true && !(Array.isArray(slots) && slots[0] === true)) return send(res, 429, { error: "Esperá un momento antes de volver a reportar." });
      const rows = await db("chat_reports", { method: "POST", body: { message_id: messageId, reporter_id: user.id, reason, details: details || null } });
      return send(res, 201, { message: "Reporte enviado para revisión.", id: rows?.[0]?.id || null });
    }

    adminGate();
    if (input.action === "queue") {
      const reports = await db("chat_reports?select=id,message_id,reporter_id,reason,details,status,created_at&status=in.(open,reviewing)&order=created_at.asc&limit=50");
      const pending = await db("chat_messages?select=id,user_id,room_id,body,moderation_state,created_at&moderation_state=eq.pending&order=created_at.asc&limit=50");
      const ids = [...new Set((reports || []).map(row => row.message_id).filter(id => UUID.test(id)))];
      const messages = ids.length ? await db(`chat_messages?select=id,user_id,room_id,body,moderation_state,created_at&id=in.(${ids.join(",")})`) : [];
      const people = [...new Set([...(reports || []).map(row => row.reporter_id), ...(pending || []).map(row => row.user_id), ...(messages || []).map(row => row.user_id)].filter(id => UUID.test(id)))];
      const profiles = people.length ? await db(`profiles?select=id,display_name&id=in.(${people.join(",")})`) : [];
      const byId = new Map((messages || []).map(row => [row.id, row]));
      const names = new Map((profiles || []).map(row => [row.id, row.display_name]));
      return send(res, 200, {
        pending_messages: (pending || []).map(row => ({ ...row, author_name: names.get(row.user_id) || "Hincha" })),
        reports: (reports || []).map(row => { const message = byId.get(row.message_id) || null; return { ...row, message: message && { ...message, author_name: names.get(message.user_id) || "Hincha" }, reporter_name: names.get(row.reporter_id) || "Hincha" }; }),
      });
    }

    const target = String(input.target_user_id || "");
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (!UUID.test(target) || reason.length < 3 || reason.length > 500) return send(res, 400, { error: "Faltan el usuario o el motivo de la acción." });
    let actionName, expiresAt = null;
    if (input.command === "hide" || input.command === "restore") {
      const messageId = String(input.message_id || "");
      if (!UUID.test(messageId)) return send(res, 400, { error: "Mensaje inválido." });
      const state = input.command === "hide" ? "hidden" : "visible";
      const changed = await db(`chat_messages?id=eq.${messageId}&user_id=eq.${target}`, { method: "PATCH", body: { moderation_state: state } });
      if (!changed?.length) return send(res, 404, { error: "No se pudo actualizar el mensaje." });
      actionName = input.command === "hide" ? "message_hidden" : "message_restored";
    } else if (input.command === "warn") {
      actionName = "warning";
    } else if (input.command === "suspend") {
      const seconds = Number(input.seconds);
      if (![3600, 86400, 604800].includes(seconds)) return send(res, 400, { error: "Elegí una suspensión de 1 hora, 1 día o 7 días." });
      expiresAt = new Date(Date.now() + seconds * 1000).toISOString();
      await db("chat_user_status?on_conflict=user_id", { method: "POST", body: { user_id: target, suspended_until: expiresAt, updated_at: new Date().toISOString() }, prefer: "resolution=merge-duplicates,return=representation" });
      actionName = "temporary_suspension";
    } else if (input.command === "resolve_report" || input.command === "dismiss_report") {
      const reportId = String(input.report_id || "");
      if (!UUID.test(reportId)) return send(res, 400, { error: "Reporte inválido." });
      const rows = await db(`chat_reports?id=eq.${reportId}`, { method: "PATCH", body: { status: input.command === "resolve_report" ? "resolved" : "dismissed", reviewed_by: user.id, reviewed_at: new Date().toISOString(), review_note: reason } });
      if (!rows?.length) return send(res, 404, { error: "No se encontró el reporte." });
      return send(res, 200, { message: "Reporte actualizado." });
    } else {
      return send(res, 400, { error: "Acción de moderación inválida." });
    }
    await db("chat_moderation_actions", { method: "POST", body: { target_user_id: target, moderator_user_id: user.id, action: actionName, reason, expires_at: expiresAt } });
    return send(res, 200, { message: "Acción registrada.", action: actionName, expires_at: expiresAt });
  } catch (error) {
    if (error.status === 403) return send(res, 403, { error: error.message });
    if (error.status === 409) return send(res, 409, { error: "Ya existe un reporte igual para este mensaje." });
    if (error.status === 400) return send(res, 400, { error: "La acción no se pudo completar con esos datos." });
    return send(res, 503, { error: "No se pudo completar la operación de chat." });
  }
};
