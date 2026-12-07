import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { createClient } from '@supabase/supabase-js';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '40kb' }));

const allowed = (process.env.ALLOWED_ORIGINS || 'https://tacosmishos.github.io')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, cb) {
    if (!origin || allowed.includes(origin)) return cb(null, true);
    return cb(new Error('Origen no autorizado'));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

const limiter = rateLimit({
  windowMs: 60_000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Has enviado muchas consultas. Espera un minuto e inténtalo otra vez.' }
});
app.use('/api/', limiter);

const { SUPABASE_URL, SUPABASE_ANON_KEY, GEMINI_API_KEY } = process.env;
const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !GEMINI_API_KEY) {
  console.warn('Faltan variables de entorno: revisa la configuración de Render.');
}

const db = createClient(
  SUPABASE_URL || 'https://example.supabase.co',
  SUPABASE_ANON_KEY || 'placeholder'
);

const safeMessages = (arr) => {
  if (!Array.isArray(arr) || arr.length < 1 || arr.length > 14) {
    throw new Error('Conversación no válida.');
  }
  return arr.map((m) => {
    if (!['user', 'assistant'].includes(m.role) || typeof m.content !== 'string') {
      throw new Error('Mensaje no válido.');
    }
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content.slice(0, 3000) }]
    };
  });
};

async function getProducts() {
  const { data, error } = await db
    .from('productos')
    .select('nombre,descripcion,precio,categoria,disponible')
    .order('categoria')
    .limit(300);

  if (error) throw error;
  return (data || []).map((p) => ({
    name: p.nombre,
    description: p.descripcion,
    price: p.precio,
    category: p.categoria,
    available: p.disponible
  }));
}

async function getAdminContext(token) {
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } }
  });

  const { data: { user }, error: authError } = await userClient.auth.getUser(token);
  if (authError || !user) {
    throw new Error('No autorizado. Inicia sesión en el panel.');
  }

  const [
    { data: orders, error: oErr },
    { data: products, error: pErr }
  ] = await Promise.all([
    userClient.from('pedidos')
      .select('numero,creado_en,nombre,servicio,items,subtotal,envio,total,estado')
      .order('creado_en', { ascending: false })
      .limit(500),
    userClient.from('productos')
      .select('nombre,precio,categoria,disponible')
      .limit(300)
  ]);

  if (oErr) {
    throw new Error('No se pudieron leer los pedidos con los permisos actuales: ' + oErr.message);
  }
  if (pErr) throw new Error('No se pudieron leer los productos: ' + pErr.message);

  const byState = {};
  const byDay = {};
  const sold = {};

  for (const o of (orders || [])) {
    const state = o.estado || 'sin estado';
    byState[state] ||= { orders: 0, total: 0, subtotal: 0, delivery: 0 };
    byState[state].orders++;
    byState[state].total += Number(o.total) || 0;
    byState[state].subtotal += Number(o.subtotal) || 0;
    byState[state].delivery += Number(o.envio) || 0;

    const day = String(o.creado_en || '').slice(0, 10) || 'fecha desconocida';
    byDay[day] ||= { orders: 0, total: 0 };
    byDay[day].orders++;
    byDay[day].total += Number(o.total) || 0;

    for (const it of (Array.isArray(o.items) ? o.items : [])) {
      const name = String(it.nombre || 'Producto sin nombre');
      const qty = Number(it.cantidad) || 0;
      const unit = Number(it.precio) || 0;
      sold[name] ||= { quantity: 0, recordedSales: 0 };
      sold[name].quantity += qty;
      sold[name].recordedSales += qty * unit;
    }
  }

  const topProducts = Object.entries(sold)
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 40);

  return {
    ordersScanned: (orders || []).length,
    ordersNewestFirst: (orders || []).slice(0, 80),
    totalsByState: byState,
    dailyTotals: byDay,
    topProducts,
    products: products || [],
    notice: 'Se analizaron como máximo los 500 pedidos más recientes. Los importes son ventas registradas; la tabla no contiene costos de producción ni costos unitarios. No calcules ganancias netas ni márgenes.'
  };
}

function systemPrompt(kind, context) {
  if (kind === 'customer') {
    return `Eres el asistente de ventas de Tacos Mishos. Habla en español claro, cordial y breve. Ayuda a elegir productos, comparar opciones, recomendar dentro del presupuesto y personalizar el pedido. Usa EXCLUSIVAMENTE los productos y precios del contexto. Nunca inventes productos, precios, ingredientes, disponibilidad, tiempos ni promociones. Si algo no aparece, dilo y recomienda consultar por WhatsApp. No confirmes que un pedido está realizado: solo la web/WhatsApp lo registra. Si el cliente desea comprar, indícale que agregue los productos al carrito y lo envíe por WhatsApp. No solicites datos personales innecesarios. Contexto actualizado del menú: ${JSON.stringify(context)}`;
  }

  return `Eres el asistente administrativo privado de Tacos Mishos. Analiza solo los datos entregados. Responde en español, con cifras claras, moneda CUP y periodos explícitos. Distingue pedidos creados, entregados, cancelados y activos. Para ventas realizadas, prioriza pedidos entregados; si el usuario pregunta por pedidos recibidos, incluye estados según corresponda. No confundas subtotal, envío y total. Puedes resumir ingresos registrados, cantidad de pedidos y productos vendidos a partir de items. No inventes costos, inventario ni datos ausentes. IMPORTANTE: ${context.notice} Si te preguntan por ganancias, explica que solo puedes informar ingresos/ventas; para ganancia real hacen falta costos por producto. Datos: ${JSON.stringify(context)}`;
}

function sendSseText(res, text) {
  if (text) res.write(`data: ${JSON.stringify({ text })}\n\n`);
}

async function streamAI(res, system, messages) {
  if (!GEMINI_API_KEY) {
    throw new Error('El backend aún no tiene configurada GEMINI_API_KEY.');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;

  const upstream = await fetch(url, {
    method: 'POST',
    headers: {
      'x-goog-api-key': GEMINI_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages,
      generationConfig: { temperature: 0.5, maxOutputTokens: 1200 }
    })
  });

  if (!upstream.ok) {
    const body = await upstream.text();
    throw new Error(`Gemini respondió ${upstream.status}: ${body.slice(0, 500)}`);
  }

  res.status(200);
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders?.();

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processEvent = (eventBlock) => {
    const dataLines = eventBlock
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());

    if (!dataLines.length) return;
    const raw = dataLines.join('\n');
    if (!raw || raw === '[DONE]') return;

    try {
      const obj = JSON.parse(raw);
      const parts = obj.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (typeof part.text === 'string' && !part.thought) {
          sendSseText(res, part.text);
        }
      }
    } catch {
      // Ignora fragmentos SSE incompletos o eventos sin JSON.
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || '';
      for (const eventBlock of events) processEvent(eventBlock);
    }

    buffer += decoder.decode();
    if (buffer.trim()) processEvent(buffer);
    res.write('data: [DONE]\n\n');
  } finally {
    reader.releaseLock();
    res.end();
  }
}

app.post('/api/chat/customer', async (req, res) => {
  try {
    const messages = safeMessages(req.body.messages);
    const products = await getProducts();
    await streamAI(res, systemPrompt('customer', { products }), messages);
  } catch (e) {
    if (!res.headersSent) {
      res.status(400).json({ error: e.message || 'No se pudo procesar la consulta.' });
    } else {
      res.end();
    }
  }
});

app.post('/api/chat/admin', async (req, res) => {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) throw new Error('Falta la sesión del administrador.');

    const messages = safeMessages(req.body.messages);
    const context = await getAdminContext(token);
    await streamAI(res, systemPrompt('admin', context), messages);
  } catch (e) {
    const status = /No autorizado|sesión/i.test(e.message) ? 401 : 400;
    if (!res.headersSent) {
      res.status(status).json({ error: e.message || 'No se pudo procesar la consulta.' });
    } else {
      res.end();
    }
  }
});

app.get('/health', (_req, res) => res.json({ ok: true, service: 'tacos-mishos-ai' }));

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Tacos Mishos IA escuchando en ${port}`));
