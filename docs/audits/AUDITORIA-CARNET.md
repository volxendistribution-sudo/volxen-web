# Auditoría del carnet de identidad — VOLXEN

Fecha: 2026-12-07
Rama: `audit/carnet-privacidad`
Base: `origin/main` (`1e711ab`)
Alcance: checkout del cliente, registro del pedido y mensaje de WhatsApp.
Tipo: auditoría de solo lectura. No se modificó código funcional.

> Documento interno. No es asesoría legal ni certifica cumplimiento.
> No se copian números de teléfono, claves ni datos reales de clientes.

## Resumen

El carnet es un campo **opcional** del checkout. El sitio lo valida, pero **no lo envía a Supabase** dentro de `crear_pedido` y **no lo guarda en ninguna tabla**. Solo se añade al texto del mensaje de WhatsApp que el cliente envía a su asesor.

Consecuencia principal: el sitio no controla la conservación ni los accesos posteriores del carnet. Una vez enviado por WhatsApp, queda fuera de la base de datos y de los paneles de VOLXEN.

## Flujo actual

1. `checkout.html:152-153` muestra el campo `#fc`, opcional, con `inputmode="numeric"`, `maxlength="13"` y `pattern="[0-9]{11}"`.
2. `pedido.js:7` lee el valor, elimina todo lo que no sea dígito y lo guarda en la variable local `ci`.
3. `pedido.js:11` valida que, si se escribe algo, tenga exactamente 11 dígitos.
4. `pedido.js:22` llama a `crear_pedido` con nombre, correo, teléfono, dirección, municipio, notas e ítems. **No incluye `ci` ni ningún campo de carnet.**
5. `pedido.js:28` construye el mensaje de WhatsApp. Si `ci` existe, añade una línea con el carnet.
6. `pedido.js:33` genera el enlace `wa(m)` y lo pone en el botón “Avisar a su asesor por WhatsApp”.
7. `volxen-core.js:15` construye el enlace `https://wa.me/<número>?text=<mensaje>`. El número sale de `C.WHATSAPP` en `config.js`.

## Datos y almacenamiento

| Punto | Hallazgo | Evidencia |
|---|---|---|
| Dato recogido | Carnet de identidad de 11 dígitos, opcional | `checkout.html:152-153`, `pedido.js:7` |
| Validación | Solo longitud y dígitos; no se valida contra una fuente oficial | `pedido.js:7,11` |
| Base de datos | No se envía a `crear_pedido` ni se guarda en `pedidos` | `pedido.js:22` |
| Paneles admin/gestor | No hay campo de carnet ni lectura del mismo | `git grep -i carnet` solo devuelve checkout/pedido |
| localStorage/sessionStorage | No se guarda el carnet | `pedido.js:7` usa una variable local |
| WhatsApp | Se incluye en el texto del mensaje al asesor | `pedido.js:28,33` |
| URL de WhatsApp | El mensaje viaja en el parámetro `text=` del enlace | `volxen-core.js:15` |
| Notas | Campo libre que sí se envía a `crear_pedido`; podría contener un carnet si el cliente lo escribe ahí | `pedido.js:22` |

## Accesos

- **Asesor**: recibe el mensaje en su WhatsApp.
- **Meta/WhatsApp**: procesa y transporta el mensaje.
- **Dispositivo del asesor**: conserva el chat, notificaciones y posibles copias de seguridad.
- **Navegador del cliente**: el enlace con el texto puede quedar en el historial si se pulsa; además el valor está en el DOM mientras se muestra la confirmación.
- **Admin/gestor de VOLXEN**: no reciben el carnet por la base de datos; no hay campo ni vista.
- **Extensiones/scripts del navegador**: podrían leer el valor del campo o del enlace generado.

## Conservación

El sitio no define ningún plazo porque no almacena el carnet. La conservación real depende de:

- el chat de WhatsApp del asesor;
- las copias de seguridad del teléfono o de WhatsApp;
- las políticas de Meta/WhatsApp;
- cualquier reenvío manual del mensaje.

No hay borrado automático, ni forma de que el cliente solicite desde la web el borrado del carnet enviado por WhatsApp.

## Riesgos identificados

1. **Finalidad no explicada en `origin/main`**: el campo se pide sin decir para qué se usa. La rama `legal/consentimiento-carnet` añade un texto de ayuda, pero no está fusionada.
2. **Conservación fuera de control**: al no guardarse en Supabase, no hay retención ni borrado gestionado por la web.
3. **Envío por URL de WhatsApp**: el carnet viaja en el parámetro `text=` del enlace; puede quedar en historial, portapapeles o registros del navegador.
4. **Acceso amplio en el dispositivo del asesor**: cualquier persona con acceso al teléfono, a WhatsApp Web o a una copia de seguridad puede verlo.
5. **Campo opcional sin minimización**: si no es necesario para el pedido, no debería pedirse.
6. **Notas libres**: aunque el campo de carnet no se guarde, el cliente podría escribir su carnet en notas y entonces sí se almacenaría en Supabase.
7. **Sin prueba de necesidad**: no hay evidencia en el repositorio de que el carnet sea imprescindible para la entrega o la facturación.

## Recomendaciones

- Decidir si el carnet es necesario. Si no lo es, retirarlo del checkout y del mensaje de WhatsApp.
- Si se mantiene:
  - explicar finalidad, base, destinatarios y plazo de conservación;
  - limitar quién puede verlo;
  - evitar incluirlo en un enlace `wa.me` con `text=` si se puede usar otro canal;
  - definir borrado y respuesta a derechos del titular;
  - documentar la conservación en WhatsApp y copias de seguridad;
  - valorar si se guarda en Supabase con RLS, cifrado y plazo, o si se mantiene fuera.
- Revisar el campo de notas para no convertir en almacenamiento indirecto de datos de identidad.
- Actualizar el aviso de privacidad y el consentimiento cuando el texto legal esté aprobado.

## Dependencias y estado

- Esta auditoría se hace desde `origin/main`.
- La rama `legal/consentimiento-carnet` contiene un texto de ayuda para el carnet y la casilla de consentimiento, pero **no está fusionada**. No se han mezclado esos cambios aquí.
- La rama `fix/checkout-formulario` contiene el `<form>` real y el envío por submit; no cambia el tratamiento del carnet.

## Pruebas realizadas

- `git grep -n -i carnet` sobre HTML, JS, SQL, TS, JSON y MD.
- Revisión de `pedido.js`, `checkout.html`, `volxen-core.js` y migraciones de `supabase/migrations`.
- Búsqueda de almacenamiento en `localStorage`/`sessionStorage`.
- No se ejecutaron pruebas de navegador ni de WhatsApp real.

## Resultado

- **Funcionalidad**: intacta; no se modificó código.
- **Datos**: el carnet no se persiste en Supabase; solo viaja en el mensaje de WhatsApp.
- **Pendiente**: decisión de negocio sobre necesidad, texto legal, conservación y canal seguro.
