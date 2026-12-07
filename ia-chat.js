/* Asistente IA de Tacos Mishos.
 * Modo cliente (por defecto):  <script src="ia-chat.js" defer></script>
 * Modo administrador (panel):  <script src="ia-chat.js" data-kind="admin" defer></script>
 * Requiere window.tmSupabase (creado por supabase-config.js).
 */
(() => {
  "use strict";

  const me = document.currentScript || document.querySelector('script[src*="ia-chat"]');
  const KIND = me && me.dataset.kind === "admin" ? "admin" : "customer";
  const FUNCTION_URL = "https://uzymbtpcfhcexcjgrixb.supabase.co/functions/v1/tacos-mishos-ai";
  const MAX_HISTORY = 12;
  const MAX_INPUT = 500;

  const TEXT = KIND === "admin"
    ? {
        title: "Asistente administrativo",
        button: "📊 Asistente",
        greeting: "Hola. Pregúntame por ventas, pedidos y productos más vendidos.",
        placeholder: "Pregunta sobre tus ventas…",
        chips: ["¿Cuánto vendimos hoy?", "Productos más vendidos", "Resumen de pedidos por estado"],
      }
    : {
        title: "Asistente Tacos Mishos",
        button: "🌮 ¿Qué me recomiendas?",
        greeting: "¡Hola! 🌮 Soy el asistente de Tacos Mishos. Te ayudo a elegir tus antojos. ¿Qué se te antoja hoy?",
        placeholder: "Escribe tu pregunta…",
        chips: ["¿Qué me recomiendas?", "Quiero algo para compartir", "¿Qué opciones tienen para un presupuesto bajo?"],
      };

  const css = `
  .tmai-btn{position:fixed;left:16px;bottom:16px;z-index:900;border:0;border-radius:999px;padding:12px 18px;background:#00473c;color:#fff;font:700 14px/1 'DM Sans',system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer}
  .tmai-btn:hover{filter:brightness(1.1)}
  .tmai-panel{position:fixed;left:16px;bottom:72px;z-index:901;width:min(380px,calc(100vw - 32px));height:min(540px,calc(100vh - 100px));display:none;flex-direction:column;background:#fff;color:#1b1b1b;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.3);overflow:hidden;font:15px/1.4 'DM Sans',system-ui,sans-serif}
  .tmai-panel.open{display:flex}
  .tmai-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:#00473c;color:#fff;font-weight:700}
  .tmai-head button{background:none;border:0;color:#fff;font-size:18px;cursor:pointer}
  .tmai-log{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#f6f4ef}
  .tmai-msg{max-width:88%;padding:9px 12px;border-radius:14px;word-wrap:break-word;overflow-wrap:anywhere}
  .tmai-msg.assistant{align-self:flex-start;background:#fff;border:1px solid #e4e0d6}
  .tmai-msg.user{align-self:flex-end;background:#00473c;color:#fff}
  .tmai-msg.error{align-self:flex-start;background:#fdecea;border:1px solid #f3b7b0;color:#7a1c12}
  .tmai-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 8px;background:#f6f4ef}
  .tmai-chips button{border:1px solid #00473c;background:#fff;color:#00473c;border-radius:999px;padding:6px 10px;font:13px 'DM Sans',system-ui,sans-serif;cursor:pointer}
  .tmai-form{display:flex;gap:8px;padding:10px;border-top:1px solid #e4e0d6;background:#fff}
  .tmai-form input{flex:1;min-width:0;border:1px solid #cfcabd;border-radius:10px;padding:10px;font:15px 'DM Sans',system-ui,sans-serif}
  .tmai-form button{border:0;border-radius:10px;padding:0 14px;background:#00473c;color:#fff;font-weight:700;cursor:pointer}
  .tmai-form button:disabled{opacity:.5;cursor:default}
  .tmai-note{padding:0 12px 8px;font-size:11px;color:#777;background:#f6f4ef}
  `;

  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tmai-btn";
  btn.textContent = TEXT.button;
  btn.setAttribute("aria-expanded", "false");

  const panel = document.createElement("section");
  panel.className = "tmai-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", TEXT.title);
  panel.innerHTML =
    '<div class="tmai-head"><span></span><button type="button" aria-label="Cerrar">✕</button></div>' +
    '<div class="tmai-log" aria-live="polite"></div>' +
    '<div class="tmai-chips"></div>' +
    '<div class="tmai-note">Asistente con IA: puede equivocarse. Confirma tu pedido por WhatsApp.</div>' +
    '<form class="tmai-form"><input type="text" autocomplete="off" aria-label="Tu mensaje"><button type="submit">Enviar</button></form>';
  panel.querySelector(".tmai-head span").textContent = TEXT.title;
  if (KIND === "admin") panel.querySelector(".tmai-note").textContent = "Asistente con IA: verifica las cifras importantes en tu panel.";

  const log = panel.querySelector(".tmai-log");
  const chips = panel.querySelector(".tmai-chips");
  const form = panel.querySelector(".tmai-form");
  const input = form.querySelector("input");
  const sendBtn = form.querySelector("button");
  input.maxLength = MAX_INPUT;
  input.placeholder = TEXT.placeholder;

  document.body.append(btn, panel);

  const history = [];
  let busy = false;

  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function fmt(text) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/^\s*[*-]\s+/gm, "• ")
      .replace(/\n/g, "<br>");
  }
  function addMsg(role, text) {
    const el = document.createElement("div");
    el.className = "tmai-msg " + role;
    if (role === "assistant") el.innerHTML = fmt(text);
    else el.textContent = text;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  function setBusy(v) {
    busy = v;
    sendBtn.disabled = v;
    input.disabled = v;
    if (!v) input.focus();
  }

  async function authHeaders() {
    const sb = window.tmSupabase;
    const key = sb && sb.supabaseKey;
    if (!key) throw new Error("El asistente no está disponible en este momento.");
    let token = key;
    if (KIND === "admin") {
      const { data } = await sb.auth.getSession();
      token = data && data.session && data.session.access_token;
      if (!token) throw new Error("Inicia sesión en el panel para usar el asistente.");
    }
    return { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + token };
  }

  async function send(text) {
    text = text.trim().slice(0, MAX_INPUT);
    if (!text || busy) return;
    chips.hidden = true;
    addMsg("user", text);
    history.push({ role: "user", content: text });
    setBusy(true);
    const bubble = addMsg("assistant", "…");
    let full = "";
    try {
      const messages = history.slice(-MAX_HISTORY);
      while (messages.length && messages[0].role !== "user") messages.shift();

      const res = await fetch(FUNCTION_URL, {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ kind: KIND, messages }),
      });

      if (!res.ok) {
        let msg = "No se pudo obtener respuesta. Inténtalo de nuevo.";
        try { msg = (await res.json()).error || msg; } catch (_) {}
        throw new Error(msg);
      }

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop();
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === "[DONE]") continue;
          try {
            const obj = JSON.parse(raw);
            if (obj.text) {
              full += obj.text;
              bubble.innerHTML = fmt(full);
              log.scrollTop = log.scrollHeight;
            }
          } catch (_) { /* fragmento incompleto */ }
        }
      }
      if (!full) throw new Error("No pude generar una respuesta. Inténtalo de nuevo.");
      history.push({ role: "assistant", content: full });
    } catch (err) {
      history.pop(); // mantiene la conversación válida (user/assistant alternados)
      bubble.className = "tmai-msg error";
      bubble.textContent = err && err.message ? err.message : "Error de conexión.";
    } finally {
      setBusy(false);
    }
  }

  function toggle(open) {
    const show = typeof open === "boolean" ? open : !panel.classList.contains("open");
    panel.classList.toggle("open", show);
    btn.setAttribute("aria-expanded", String(show));
    if (show) input.focus();
  }

  addMsg("assistant", TEXT.greeting);
  TEXT.chips.forEach((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = c;
    b.addEventListener("click", () => send(c));
    chips.appendChild(b);
  });

  btn.addEventListener("click", () => toggle());
  panel.querySelector(".tmai-head button").addEventListener("click", () => toggle(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = input.value;
    input.value = "";
    send(t);
  });
})();
