# Revisión de documentación legal — VOLXEN

Fecha: 2026-12-07
Rama: `legal/documentacion`
Base: `legal/consentimiento-carnet` (`8bf005e`)
Alcance: privacidad, cookies/almacenamiento, condiciones de compra, garantía y devoluciones.
Tipo: revisión documental. No se modificaron textos legales ni se inventaron datos.

> Documento interno. No es asesoría legal ni certifica cumplimiento.
> Los textos revisados siguen siendo borradores con `[PENDIENTE]`.

## Resumen

- Existen tres borradores: `privacidad.html`, `terminos.html` y `devoluciones.html`.
- **No existe** una página independiente de cookies.
- Los tres borradores tienen `noindex, nofollow`, no están en el sitemap y no se enlazan desde el footer.
- `build:html` sí copia los tres a `dist/`.
- El consentimiento de checkout, consulta y login enlaza a `privacidad.html`.
- No hay revisión legal externa ni datos definitivos de la empresa.
- No se ha publicado ningún texto definitivo.

## Estado por archivo

| Archivo | Contenido | `[PENDIENTE]` | Robots | Build | Enlaces |
|---|---|---:|---|---|---|
| `privacidad.html` | Aviso de privacidad en 11 secciones | 13 líneas | `noindex, nofollow` | Sí | checkout, consulta, login, páginas legales |
| `terminos.html` | Términos y condiciones en 12 secciones | 13 líneas | `noindex, nofollow` | Sí | páginas legales |
| `devoluciones.html` | Garantía y devoluciones en 9 secciones | 10 líneas | `noindex, nofollow` | Sí | páginas legales |
| `cookies.html` | No existe | — | — | No | — |

## Qué cubre cada borrador

### Privacidad

Secciones: responsable, datos recogidos, finalidades, carnet, almacenamiento local, conservación, terceros, derechos, seguridad, menores, cambios y contacto.

Pendiente principal: identidad legal, inventario de datos, base y finalidades, plazos, carnet, cookies/almacenamiento, proveedores, derechos, seguridad, menores y fecha.

### Términos y compra

Secciones: titular, objeto, productos, precios y pagos, pedidos, entrega, garantía, cuenta, uso aceptable, propiedad intelectual, responsabilidad, cambios/contacto/conflictos.

Pendiente principal: ámbito territorial, idioma, aceptación, disponibilidad, monedas, impuestos, comprobantes, costos de envío, aceptación del pedido, cancelación, zonas/plazos de entrega, cuenta, licencias y resolución de conflictos.

### Garantía y devoluciones

Secciones: alcance, plazo, solicitud, evaluación, soluciones, costos, exclusiones, certificado y contacto.

Pendiente principal: productos cubiertos, plazo, canal, datos del reclamo, evaluación, plazos de respuesta, reparación/reemplazo/reembolso, costos de envío, exclusiones, relación con el certificado y horario de atención.

### Cookies y almacenamiento

No hay página propia. `privacidad.html` incluye una sección de almacenamiento local y otra de terceros, pero ambas tienen `[PENDIENTE]`.

No se encontraron cookies propias, analíticas ni píxeles en el código revisado. Sí hay `localStorage` para carrito, sesión, PKCE, historial, pedidos, preferencias y notificaciones. Si se añade analítica o cookies no esenciales, hará falta banner y consentimiento.

## Información que falta

### Identidad y contacto

- Razón social.
- Domicilio.
- Correo de privacidad y consumo.
- Teléfono o canal de atención.
- Representante responsable.

### Privacidad

- Inventario completo de datos.
- Finalidades y base jurídica.
- Plazos de conservación.
- Encargados y terceros.
- Región de Supabase y transferencias.
- DPA o contrato con Supabase.
- Procedimiento de derechos del titular.
- Medidas de seguridad y respuesta ante incidentes.
- Política de menores.
- Fecha de entrada en vigor.

### Carnet

- Si es necesario.
- Si no lo es, retirarlo.
- Si se mantiene: finalidad, base, acceso, conservación y borrado.
- Confirmar el canal de envío por WhatsApp y su conservación.

### Compra

- Proceso de compra y momento de aceptación.
- Monedas y medios de pago.
- Impuestos, comprobantes y cargos.
- Costo de entrega visible antes de confirmar.
- Zonas, plazos y quién recibe.
- Cancelación y disponibilidad.

### Garantía y devoluciones

- Plazo y cobertura.
- Exclusiones.
- Canal y datos del reclamo.
- Plazos de respuesta.
- Reparación, reemplazo o reembolso.
- Costos de envío.
- Relación con el certificado.
- Horario de atención.

### Cookies y licencias

- Confirmar cookies propias y de terceros.
- Confirmar analítica.
- Inventario de `localStorage`.
- Banner solo si hace falta.
- Licencia OFL de Inter Tight.
- Aviso de Font Awesome.
- Procedencia de fotos, PDF y capturas.
- Créditos o página de licencias.

## Integración y publicación

- `privacidad.html` está enlazada desde `checkout.html`, `consulta.html` y `login.html`.
- `terminos.html` y `devoluciones.html` solo se enlazan entre las páginas legales; no hay enlaces desde el footer ni desde la compra.
- Las tres tienen `noindex, nofollow`.
- No aparecen en `sitemap.xml`.
- `robots.txt` no las menciona.
- `build:html` las copia a `dist/`.
- No se ejecutó el build en esta revisión.

## Dependencias

- Esta rama parte de `legal/consentimiento-carnet`.
- Esa rama contiene los borradores de `legal/paginas-base` mediante cherry-pick (`6ab7967`) y el consentimiento en checkout/consulta/login (`8bf005e`).
- No se han mezclado cambios funcionales nuevos en esta rama; solo se añade este informe.
- `audit/carnet-privacidad` documenta el tratamiento real del carnet.

## Decisiones pendientes

- ¿Se publican las páginas o se mantienen ocultas hasta la revisión legal?
- ¿Se enlazan desde el footer?
- ¿Se quita `noindex` y se añaden al sitemap?
- ¿Se crea una página de cookies o basta la sección de privacidad?
- ¿Se retira el carnet o se mantiene?
- ¿Hay revisión legal externa?
- ¿Se añaden licencias y créditos de assets?

## Pruebas realizadas

- `grep` de `[PENDIENTE]` en los tres borradores.
- Revisión de encabezados y secciones.
- `git grep` de enlaces a páginas legales.
- Revisión de `package.json` (`build:html`), `sitemap.xml` y `robots.txt`.
- No se ejecutaron validadores HTML ni pruebas de navegador.

## Resultado

- **Textos legales**: siguen siendo borradores; no se han modificado.
- **Cookies**: no hay página propia; la sección de privacidad sigue pendiente.
- **Publicación**: no están indexados ni enlazados desde el footer.
- **Pendiente**: datos reales de la empresa, decisiones de publicación y revisión legal.
