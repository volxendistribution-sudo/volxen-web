# Rate limiting y CAPTCHA — VOLXEN

Fecha: 2026-12-09
Ámbito: RPC públicas de escritura (`crear_pedido`, `registrar_consulta_v2`) y formularios que las invocan (`checkout.html`, `consulta.html`).

> Documento interno. No sustituye a la configuración real de Cloudflare/Supabase.

## Qué se ha añadido en el repositorio

- `pedido.js` y `js/pages/consulta.js` incluyen un guard de envío que guarda marcas temporales en `localStorage` (`vx_envio_pedido`, `vx_envio_consulta`):
  - mínimo 20 s entre envíos;
  - máximo 10 envíos por hora por navegador;
  - mensaje al usuario cuando se supera el límite.

Este guard **solo evita envíos repetidos accidentales desde la interfaz**. No es una medida de seguridad real: cualquier cliente puede borrar `localStorage` o llamar a la RPC directamente.

## Por qué el guard no basta

Las llamadas van del navegador directamente a `https://<proyecto>.supabase.co/rest/v1/rpc/...`. Un Worker de Cloudflare Pages para el dominio del sitio no intercepta ese tráfico porque va a otro origen (`*.supabase.co`). Por tanto el límite de borde debe aplicarse en Supabase o delante de Supabase.

## Opciones de protección real (recomendado)

### 1. Cloudflare Rate Limiting sobre el dominio de Supabase

Si el proyecto Supabase está detrás de Cloudflare (registro A/CNAME proxied), crear reglas de Rate Limiting:

- Ruta: `/rest/v1/rpc/crear_pedido`
- Ruta: `/rest/v1/rpc/registrar_consulta_v2`
- Método: `POST`
- Umbral sugerido inicial: 10 peticiones / 1 minuto por IP.
- Acción: `block` (o `managed challenge`).
- Registrar coincidencias para ajustar el umbral.

También se puede usar la API de Cloudflare (Rulesets / Rate Limiting) para versionar las reglas.

### 2. Turnstile (CAPTCHA) con verificación en servidor

Turnstile necesita verificación del token en el servidor. En una app estática con Supabase, hay dos caminos:

- Worker propio que reciba el token, lo valide con `https://challenges.cloudflare.com/turnstile/v0/siteverify` y solo entonces reenvíe la petición a Supabase; o
- validación dentro de la RPC usando `pg_net` contra la API de Turnstile.

Pasos:

1. Crear un site key y un secret key en Cloudflare Turnstile.
2. Añadir el widget en `checkout.html`, `consulta.html` y `login.html` (acceso y registro).
3. Verificar el token en servidor antes de completar el envío.
4. No poner nunca el secret key en archivos cliente.

Implementación actual:

- `js/anti-bot.js` renderiza Turnstile visible (`appearance: always`) en los contenedores `[data-vx-turnstile]` y llama a `POST /api/turnstile/verify` antes de enviar.
- `worker/index.mjs` valida el token contra `siteverify` usando el secreto `TURNSTILE_SECRET_KEY` del Worker.
- Si `siteverify` acepta el token, el Worker firma una prueba temporal `x-vx-turnstile` con `TURNSTILE_PROOF_SECRET`; el cliente la envía en las escrituras a Supabase.
- La migración `20261224090000_turnstile_server.sql` crea `turnstile_config`, `vx_turnstile_prueba_valida` y `vx_turnstile_exigir`. Cuando `turnstile_config.activo` es `true`, `vx_bot_exigir` exige una prueba válida además del PoW `x-vx-bot`; la prueba caduca a los 180 segundos y solo puede generarla el Worker tras superar Turnstile.
- El secreto de firma se guarda como secret del Worker (`TURNSTILE_PROOF_SECRET`) y en `turnstile_config.secreto`, que tiene RLS y permisos revocados para `anon`/`authenticated`. Ambos valores deben coincidir.
- El reto PoW (`x-vx-bot`) y los límites de la base siguen activos como segunda capa.

### 3. Límites dentro de las RPC (defensa en profundidad)

En las funciones SQL se pueden añadir controles baratos:

- límite de tamaño de textos y cantidad por producto (ya aplicado en `crear_pedido`);
- máximo de productos por pedido (ya aplicado: 50);
- ventana temporal por teléfono/contacto usando una tabla de contadores;
- rechazo de duplicados idénticos en pocos segundos.

## Pendiente

- Configurar las reglas reales de Cloudflare/Supabase (no viven en el repositorio).
- Ajustar umbrales con datos reales de tráfico.
- Probar el flujo completo contra un entorno de pruebas antes de producción.
