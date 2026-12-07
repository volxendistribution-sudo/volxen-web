# Auditoría de seguridad y Supabase

Fecha: 2026-12-07

Rama: `audit/security-supabase`

Base: `origin/main` (`1e711ab`)

## Alcance

Revisión estática del repositorio: cliente web, configuración de Cloudflare/Wrangler, migraciones SQL de Supabase, políticas RLS, funciones `security definer`, permisos y pruebas de seguridad existentes.

No se accedió al proyecto real de Supabase ni a Cloudflare. No se ejecutaron migraciones, consultas SQL, pruebas de penetración ni pruebas de carga. Las conclusiones sobre el estado efectivo de la base de datos son inferencias a partir de las migraciones versionadas.

## Resumen ejecutivo

La base revisada tiene una postura de seguridad considerablemente mejor que la de un proyecto típico: RLS activo en las tablas públicas, roles gestionados en `public.user_roles`, funciones de autorización con `security definer` y `search_path` fijo, permisos amplios revocados y pruebas que verifican políticas y accesos.

No se encontraron claves privadas, `service_role` ni secretos de servidor en archivos cliente. `config.js` solo contiene la URL y una clave publicable de Supabase.

Los riesgos principales no están en las políticas RLS, sino en la capa de entrega y en funciones públicas no versionadas:

1. No hay CSP ni cabeceras de seguridad configuradas para el sitio estático.
2. La sesión se guarda en `localStorage`, lo que agrava cualquier XSS.
3. `crear_pedido` y `consultar_pedido_tracking` se invocan públicamente, pero su definición no está en las migraciones: no se puede verificar su validación real.
4. Las RPC públicas de escritura no muestran rate limiting ni CAPTCHA en el repositorio.
5. Quedan detalles menores de endurecimiento: función legacy `is_admin()` y permiso de ejecución sobre una función trigger. Los paneles privados ya declaran `noindex`.

## Hallazgos

### 1. Sin CSP ni cabeceras de seguridad — Media-alta (mitigado en esta rama)

**Evidencia**

- `wrangler.jsonc:1-11` solo configura assets y observabilidad; no define cabeceras.
- Antes de esta rama no existía `_headers` ni `_redirects` en el repositorio.
- No se encontró `Content-Security-Policy`, `X-Frame-Options`, `Strict-Transport-Security`, `Referrer-Policy` ni `Permissions-Policy` en HTML o configuración.

**Estado**

Esta rama añade `_headers` y el build lo publica en `dist/`. La CSP usa `'unsafe-inline'` porque la aplicación tiene scripts y estilos inline; reduce el riesgo de recursos externos y framing, pero no sustituye una CSP basada en nonces o hashes a medio plazo.

**Impacto**

Un XSS tendría menos barreras para ejecutar código, robar la sesión de `localStorage` o manipular el panel. `admin.html` y `gestor.html` podrían ser embebidos en un iframe de terceros si no se envía `frame-ancestors`/`X-Frame-Options`.

**Recomendación**

Añadir un archivo `_headers` para Cloudflare Pages o configurar cabeceras equivalentes en el Worker. Como mínimo:

- `Content-Security-Policy` restrictiva, permitiendo solo orígenes necesarios de Supabase, WhatsApp y recursos propios.
- `X-Frame-Options: DENY` o `frame-ancestors 'none'`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- `Permissions-Policy` limitando cámara, micrófono y geolocalización.
- `Strict-Transport-Security` cuando el dominio esté estable.

Validar la CSP en modo reporte antes de aplicarla en producción.

### 2. Tokens de sesión en `localStorage` — Media

**Evidencia**

- `auth.js:9` define `SESSION_KEY = "vx_sesion"`.
- `auth.js:36-55` lee, guarda y borra la sesión completa, incluidos `access_token` y `refresh_token`, en `localStorage`.
- `auth.js:80-106` hidrata el rol desde `mi_rol`, pero la sesión sigue siendo accesible por JavaScript.

**Impacto**

Cualquier XSS puede exfiltrar tokens y suplantar al usuario. La ausencia de CSP aumenta este riesgo.

**Recomendación**

A medio plazo, mover la gestión de sesión a cookies `HttpOnly`, `Secure` y `SameSite` mediante un backend/BFF o un patrón equivalente. Si se mantiene `localStorage`, aplicar CSP estricta, revisar todos los puntos de `innerHTML`, acortar la vida del token y rotar refresh tokens. No se debe considerar `localStorage` como almacenamiento seguro.

### 3. `crear_pedido` público sin definición versionada — Media

**Evidencia**

- `pedido.js:22` llama a `/rest/v1/rpc/crear_pedido` con `producto_id` y `cantidad`.
- `20261026092000_fase0_grants.sql:25` concede ejecución a `anon` y `authenticated`.
- `20261022_admin_rls.sql:23-31` solo verifica que la función exista y sea `security definer`; no hay cuerpo SQL en el repositorio.
- `20261026093000_fase0_assertions.sql` no valida precios, stock ni el cuerpo de `crear_pedido`.

**Impacto**

No se puede verificar estáticamente que el servidor calcule precios, valide stock, limite cantidades o rechace productos inactivos. El cliente solo envía ID y cantidad, lo que es correcto, pero la garantía real depende de una función no versionada.

**Recomendación**

Versionar la definición completa de `crear_pedido` en una migración. Debe validar producto activo, disponibilidad, cantidad máxima, precio y total en servidor; no debe confiar en precios del cliente. Añadir pruebas SQL o de integración contra una base de prueba.

### 4. RPC públicas de escritura sin rate limiting visible — Media

**Evidencia**

- `crear_pedido` se concede a `anon` y `authenticated` (`20261026092000_fase0_grants.sql:25`).
- `registrar_consulta_v2` se concede a `anon` y `authenticated` (`20261025_consultas_cliente.sql:118-119`).
- No se encontró CAPTCHA, Turnstile, rate limiting ni cuota en el repositorio.

**Impacto**

Un atacante puede automatizar pedidos o consultas, generar ruido, consumir cuotas y almacenar datos falsos. También puede afectar la disponibilidad del proyecto Supabase.

**Recomendación**

Aplicar rate limiting en Cloudflare o en un Worker delante de las RPC, añadir Turnstile/CAPTCHA en formularios públicos y limitar tamaño/frecuencia por IP y por sesión. Mantener las RPC idempotentes cuando sea posible.

### 5. Consulta pública de consultas con coincidencia parcial — Baja

**Evidencia**

- `20261025_consultas_cliente.sql:99-116` define `consultar_consulta(p_codigo, p_contacto)`.
- La condición usa `lower(c.contacto) like '%' || lower(btrim(p_contacto)) || '%'` y exige solo 6 caracteres de contacto (`:111-112`).
- Devuelve código, tipo, estado, código de pedido y fecha; no devuelve el mensaje.

**Impacto**

Con un código de consulta y una subcadena del contacto se puede confirmar la existencia y estado de una consulta. El código incluye fecha y 8 caracteres aleatorios, lo que reduce la probabilidad de enumeración, pero la comprobación es más débil que una coincidencia exacta.

**Recomendación**

Usar coincidencia exacta de contacto o un token aleatorio de un solo uso. Añadir rate limiting específico para esta RPC y no revelar si el código existe cuando la verificación falla.

### 6. Función legacy `is_admin()` basada en `app_metadata` — Baja

**Evidencia**

- `20261022_admin_rls.sql:57-65` define `public.is_admin()` leyendo `auth.jwt() -> 'app_metadata' ->> 'role'`.
- La migración posterior `20261026091000_fase0_rls_hardening.sql` reemplaza las políticas por `public.vx_is_admin()`.
- `20261026092000_fase0_grants.sql:22-23` revoca todas las funciones y no vuelve a conceder `is_admin()` a `anon`/`authenticated`.
- `20261026093000_fase0_assertions.sql:1-145` verifica el modelo nuevo.

**Impacto**

No se observa explotación directa: la función queda sin `EXECUTE` para los roles cliente y las políticas finales usan `vx_is_admin()`. El riesgo es de mantenimiento: una migración futura podría reutilizarla y volver a confiar en `app_metadata`.

**Recomendación**

Eliminar `is_admin()` o marcarla como obsoleta y añadir una prueba que impida su uso en políticas nuevas. Mantener `user_roles` como única fuente de verdad.

### 7. `EXECUTE` sobre función trigger de precios — Baja

**Evidencia**

- `20261125090000_gestor_precio_guardado_fix.sql:157-160` revoca la función de `public, anon` y concede `EXECUTE` a `authenticated`.
- La migración anterior `20261124090000_gestor_precio_guardado.sql:144-145` la revocaba también de `authenticated`.

**Impacto**

La función retorna `trigger`, por lo que no debería poder invocarse directamente como RPC. Aun así, el permiso es innecesario y amplía la superficie si cambia el tipo de retorno o se reutiliza la función.

**Recomendación**

Revocar `EXECUTE` de `authenticated` y dejar la función solo para el trigger. Verificar que el trigger sigue funcionando sin ese permiso.

### 8. Paneles privados ya declaran `noindex` — Informativa

**Evidencia**

- `admin.html:6` incluye `<meta name="robots" content="noindex">`.
- `gestor.html:6` incluye `<meta name="robots" content="noindex, nofollow">`.
- La autorización real se hace por RPC/RLS (`admin.html:642-646`, `js/pages/gestor.js:4435-4447`).

**Impacto**

Ninguno directo: la metaetiqueta evita la indexación y no sustituye la autorización del servidor.

**Recomendación**

Añadir además `X-Robots-Tag: noindex` para paneles y rutas de cuenta como defensa en profundidad. Mantener RLS/RPC como control principal.

### 9. Clave publicable duplicada en script — Informativa

**Evidencia**

- `scripts/generate-sitemap.js:13` contiene una clave publicable de Supabase hardcodeada.
- `tests/security.test.js:144-168` confirma que los archivos cliente no contienen `service_role` ni secretos privados.

**Impacto**

La clave publicable está diseñada para ser pública, por lo que no es un secreto. El problema es de mantenimiento: si se rota, el script puede quedar desactualizado.

**Recomendación**

Leer la configuración desde una variable de entorno o desde un archivo no versionado. No usar nunca una `service_role` en el cliente.

## Controles positivos verificados

- RLS activo en las tablas públicas revisadas: `administradores`, `categorias`, `consultas`, `ofertas`, `operadoras`, `pedido_contadores`, `pedido_historial`, `pedido_items`, `pedidos`, `productos`, `user_roles`, `role_audit`, `promotores`, `gestor_notificaciones_producto`, `pedido_garantias`, `gestor_precio_guardado`.
- `20261026091000_fase0_rls_hardening.sql` restringe escrituras administrativas a `vx_is_admin()` y mantiene lecturas públicas solo donde corresponde.
- `20261026090000_fase0_role_foundation.sql:29-102` centraliza roles en `user_roles`; `vx_role()`, `vx_is_admin()`, `mi_rol()` y funciones relacionadas usan `security definer` y `search_path`.
- `vx_set_role()` y `vx_revoke_role()` validan administrador, evitan auto-cambio y protegen al último administrador (`20261026090000_fase0_role_foundation.sql:143-243`).
- `20261026092000_fase0_grants.sql` revoca permisos amplios y concede solo los necesarios; `20261026093000_fase0_assertions.sql` verifica accesos y políticas.
- `crear_pedido_gestor()` valida rol activo, producto disponible y precios calculados en servidor; concede ejecución solo a `authenticated` (`20261027120000_fase2_crear_pedido_gestor.sql:150-218`, `:319-405`, `:520-542`).
- `mis_pedidos()` y `mis_consultas()` filtran por `auth.uid()` y están reservadas a `authenticated` (`20261023_user_accounts.sql:16-85`, `20261025_consultas_cliente.sql:74-122`).
- Storage: lectura pública limitada al bucket `productos`, escritura solo para administradores, y aserciones de RLS y ausencia de escritura anónima (`20261026091000_fase0_rls_hardening.sql:127-141`, `20261026093000_fase0_assertions.sql:77-119`).
- Garantías: token aleatorio de 32 bytes en hexadecimal, mínimo 64 caracteres, y consulta pública limitada a datos no personales (`20261031154756_fase2_garantias_qr.sql:10-18`, `:151-235`).
- Precios de gestor: RLS por `gestor_id` y trigger que valida rango de precio (`20261124090000_gestor_precio_guardado.sql:14-65`, `:71-142`).
- No se encontraron `service_role`, `sb_secret_`, claves privadas ni JWT con privilegios en los archivos revisados.

## Pruebas ejecutadas

- `node --test tests/security.test.js`: 15 pruebas, 15 correctas.
- Búsqueda de `service_role`, `sb_secret_`, `PRIVATE_KEY`, `BEGIN PRIVATE KEY` y JWT: sin hallazgos privados.
- Revisión estática de migraciones, `auth.js`, `wrangler.jsonc`, `config.js` (sin imprimir valores) y políticas RLS.

## Limitaciones

- No se verificó el estado real de Supabase, Cloudflare, storage, backups, logs ni configuración de Auth.
- No se ejecutaron las migraciones ni se probaron las RPC contra una base real.
- No se hizo pentesting, fuzzing ni revisión manual exhaustiva de todos los `innerHTML`.
- No se auditó la configuración del proveedor OAuth (Google/Facebook), plantillas de correo, límites de Auth ni rotación de claves.
- No se auditó el contenido de `dist/`; se asume que se genera desde las fuentes revisadas.
- No se verificó si existen políticas o funciones creadas fuera del repositorio, especialmente `crear_pedido` y `consultar_pedido_tracking`.

## Prioridad recomendada

1. Validar en producción la CSP y añadir HSTS cuando el dominio esté estable.
2. Versionar y revisar `crear_pedido` y `consultar_pedido_tracking`.
3. Añadir rate limiting/CAPTCHA a RPC públicas de escritura.
4. Endurecer la sesión (cookies `HttpOnly` o CSP estricta + revisión XSS).
5. Limpiar `is_admin()` legacy y el permiso de la función trigger.
6. Documentar y probar el estado real de RLS/Storage en el proyecto Supabase.
