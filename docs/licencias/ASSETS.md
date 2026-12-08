# Inventario y procedencia de assets

> Documento interno. No afirma derechos que no estén documentados.
> Antes de publicar un asset de terceros, confirmar autor, licencia y permiso.

## Marca y diseño

| Asset | Uso | Estado | Acción |
|---|---|---|---|
| `logo.svg`, `logo-negativo.svg`, `logo-light.svg`, `logo-dark.svg` | Logo del sitio | Propio, sin cesión formal en el repo | Guardar documento de autoría |
| `logo*.png`, `brand/png/*` | Versiones PNG del logo | Propio, sin cesión formal | Guardar documento de autoría |
| `brand/colores.css`, `brand/colores.json`, `brand/paleta-muestras.png` | Paleta de marca | Propio | Sin acción |
| `public/categorias/*.svg` | Ilustraciones de categorías | Propio, sin cesión formal | Guardar documento de autoría |
| `public/icons-features/*.svg` | Iconos de características | Propio, sin cesión formal | Guardar documento de autoría |
| `iconos-volxen.zip` | Kit de iconos | Propio, sin cesión formal | Guardar documento de autoría |
| `volxen-kit-de-marca-completo.zip` | Kit de marca | Contenido no auditado | Revisar antes de distribuir |
| `brand/VOLXEN_plantilla_limpia_1440x1260.png` | Plantilla de producto | Propio; pendiente cambiar la X por la V | Actualizar según `brand/LEEME-plantilla.md` |
| `brand/plantilla-producto-oficial-cambiar-X-por-V.jpg` | Plantilla de producto | Propio; pendiente cambiar la X por la V | Actualizar |
| `brand/fondo-plantilla.jpg` | Fondo de plantilla | Propio, sin cesión formal | Guardar documento de autoría |
| `VOLXEN_plantilla_limpia_1440x1260.png` | Copia en raíz | Duplicado probable | Confirmar y eliminar duplicado si no se usa |
| `preview-tarjeta.html` | Vista previa interna | Propio | Sin acción |

## Contenido de terceros o no verificado

| Asset | Uso | Estado | Acción |
|---|---|---|---|
| `Catalogo_TODOS_Oriban_Luis_Sambrana_d_az (3) (1).pdf` | Catálogo de proveedor | Tercero; permisos no documentados | No publicar sin autorización |
| `Screenshot_20261025-194850_Gallery.jpg` | Captura | Origen no verificado | Identificar autor o retirar |
| `files.zip` | Archivo comprimido | Contenido no auditado | Revisar antes de distribuir |
| Fotos de producto servidas por Supabase | Catálogo | Origen no verificado | Documentar proveedor y permiso por producto |
| Iconos de Font Awesome | Interfaz | Tercero, licencias en `THIRD-PARTY-NOTICES.md` | Mantener aviso |
| Iconos de Lucide | Compartir producto | Tercero, licencia ISC | Mantener aviso |

## Fuentes

| Fuente | Archivos | Licencia | Estado |
|---|---|---|---|
| DM Sans | `public/fonts/DM-Sans-*` | SIL OFL 1.1 | Texto en `public/fonts/OFL-DM-Sans.txt` |
| Inter Tight | `public/fonts/InterTight-*` | SIL OFL 1.1 | Texto en `public/fonts/OFL-InterTight.txt`; falta aviso de copyright original |

## Reglas

1. No usar una foto de producto si no se puede demostrar permiso.
2. No publicar el catálogo del proveedor sin autorización.
3. No eliminar avisos de licencia de archivos de terceros.
4. Registrar cada asset nuevo en esta tabla.
5. Guardar fuera del repositorio los documentos de cesión o permiso.
