# Actualización del backend de Tacos Mishos para Gemini

## Archivos
- `server.js`: sustituye el servidor actual.
- `.env.example`: plantilla de variables, sin secretos.

## En GitHub
Dentro de `taqueria/backend`:
1. Abre `server.js`, edítalo y reemplaza todo el contenido por el archivo de este paquete.
2. Abre `.env.example`, edítalo y reemplaza todo el contenido.
3. Conserva `package.json` sin cambios.
4. No subas un archivo `.env` real ni la clave Gemini.

## Variables en Render
Configura:
- `SUPABASE_URL`: API URL del proyecto Supabase.
- `SUPABASE_ANON_KEY`: clave Publishable (o `anon` heredada) de Supabase.
- `GEMINI_API_KEY`: clave creada en Google AI Studio.
- `GEMINI_MODEL`: `gemini-2.5-flash`.
- `ALLOWED_ORIGINS`: `https://tacosmishos.github.io`

Elimina las variables antiguas `AI_GATEWAY_API_KEY` y `AI_MODEL`.

## Render
- Root Directory: `backend`
- Build Command: `npm install`
- Start Command: `npm start`
- Node: 20 o superior
- Health Check Path: `/health`

Después de guardar las variables, realiza un nuevo deploy. Comprueba primero:
`https://TU-SERVICIO.onrender.com/health`

Debe devolver JSON con `ok: true`.

## Notas
El backend conserva las rutas `/api/chat/customer` y `/api/chat/admin`, el acceso de administrador mediante token Supabase, el acceso a productos y pedidos, el rate limit y el formato SSE que consume el frontend.
