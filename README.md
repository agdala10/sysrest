# 🍽️ Sysrest

**Sistema completo para restaurantes** — Caja (POS), pedidos web para meseros, pantalla de cocina en tiempo real, menú con imágenes, recibos con QR + correo, ajustes (IVA/propina), reportes diario/semanal/quincenal/mensual y **backup/restore**.

> ✨ **Desarrollado por Agdala · 2026** · `power by agdala 2026`
> 📧 Contacto: **agdala.sv@gmail.com** · ☕ **Invítame a una taza de café**
> 🌐 Landing page (GitHub Pages): **https://agdala10.github.io/sysrest**

---

## 📸 Así se ve el sistema

### 🧾 Caja / Punto de venta
| | |
|---|---|
| ![Caja / POS](images/caja/caja1.png) | ![Cobrar](images/caja/caja-cobrar.png) |
| ![Recibo con QR](images/caja/caja-recibo-impreso.png) | ![Recibo](images/caja/caja-recibo.png) |
| ![Reportes](images/caja/caja-reportes.png) | ![Editar menú](images/caja/caja-editar-menu.png) |
| ![Ajustes](images/caja/caja-ajustes.png) | |

### 🧑‍🍳 Meseros (web móvil)
| | | |
|---|---|---|
| ![Mesas](images/mesero/mesero-mesas.png) | ![Ordenar](images/mesero/mesero-ordenar.png) | ![Orden lista](images/mesero/mesero-orden-lista.png) |

### 🔥 Cocina (KDS en vivo)
| | | |
|---|---|---|
| ![Nueva](images/cocina/cocina-orden.png) | ![Preparando](images/cocina/cocina-orden-preparada.png) | ![Lista](images/cocina/cocina-orden-lista.png) |

> Demo en video: [`images/video.mp4`](images/video.mp4) · Landing con galería y efectos en [`docs/`](docs/).

---

## 📑 Índice

1. [¿Qué es Sysrest?](#-qué-es-sysrest)
2. [Cómo funciona el sistema de restaurante (detalle)](#-cómo-funciona-el-sistema-de-restaurante-detalle)
3. [Módulos](#-módulos)
4. [Instalación](#-instalación)
5. [Uso diario](#-uso-diario)
6. [Caja / POS](#-caja--pos)
7. [Meseros](#-meseros)
8. [Cocina (KDS)](#-cocina-kds)
9. [Menú](#-menú)
10. [Recibos](#-recibos)
11. [Correo (SMTP)](#-correo-smtp)
12. [Reportes](#-reportes)
13. [Ajustes](#-ajustes)
14. [Usuarios y roles](#-usuarios-y-roles)
15. [Backup y restore](#-backup-y-restore)
16. [Arquitectura y tecnología](#-arquitectura-y-tecnología)
17. [API REST](#-api-rest)
18. [Tiempo real (SSE)](#-tiempo-real-sse)
19. [Estructura del proyecto](#-estructura-del-proyecto)
20. [Datos y persistencia](#-datos-y-persistencia)
21. [Seguridad](#-seguridad)
22. [Inicio automático (systemd)](#-inicio-automático-systemd)
23. [Pruebas](#-pruebas)
24. [Producción](#-producción)
25. [FAQ](#-faq)
26. [Soporte / contacto](#-soporte--contacto)

---

## ✨ ¿Qué es Sysrest?

Sysrest es una aplicación web **autocontenida** (sin nube obligatoria) que conecta todas las partes de un restaurante:

- **🧾 Caja / POS** en la PC principal: arma tickets, cobra y emite recibos.
- **🧑‍🍳 Meseros** en tablet/celular (misma red Wi-Fi): toman pedidos y los mandan a cocina.
- **🔥 Cocina** en pantalla KDS: ve pedidos en vivo, marca preparando/listo, avisa al mesero.
- **🍽️ Menú** editable: platos, precios, categorías, imágenes, opciones, mesas.
- **📊 Reportes** automáticos: diario, semanal, quincenal, mensual + CSV.
- **💾 Backups**: respaldo/restauración con copia automática previa.
- **⚙️ Ajustes**: datos del restaurante, IVA %, propina %, moneda, QR, correo, usuarios.

Corre con **Node.js + SQLite** local. No necesita internet para operar (el correo es opcional).

---

## 🔁 Cómo funciona el sistema de restaurante (detalle)

### Flujo completo de una orden

```
   MESERO (tablet/celular)                 COCINA (KDS)                 CAJA (POS)
   ─────────────────────                   ────────────                 ──────────
 1) Login (usuario+contraseña)
 2) Elige MESA (o para llevar)
 3) Elige PLATOS + OPCIONES + cantidades
    (ej. pupusas: queso con loroco,
     frijol con queso, revueltas...)
 4) "Enviar a cocina" ───────────────▶  5) Aparece en vivo (SSE)
                                        6) "Preparando"
                                        7) "Orden lista" ───────────▶  aviso al mesero
                                                                       (sonido + notificación)
                                                                    8) Caja cobra:
                                                                       efectivo (cambio) /
                                                                       tarjeta / transferencia
                                                                    9) RECIBO con QR + email
                                                                   10) Pedido cerrado
```

### Detalle por etapa

1. **Login obligatorio para meseros.** Usuario + contraseña creados en *Ajustes → Usuarios*. El administrador también entra a caja. Sesiones con **JWT** (12 h).
2. **Selección de mesa.** Mesas configurables (p. ej. Mesa 1..N). Soporta `para llevar`. La mesa se libera al cobrar.
3. **Selección de platos.** Catálogo por categorías con imagen, precio e indicador de disponibilidad. Si el plato tiene **grupos de opciones**, se abre un modal para elegir (ej. relleno de pupusa). Cada opción puede sumar **precio extra**. Cantidades y notas por plato.
4. **Opciones (ejemplo pupusas).** Grupo “Relleno” con opciones como *queso con loroco*, *frijol con queso*, *revueltas*, *chicharrón*, *ayote*, cada una con delta de precio. Los grupos se crean en *Menú → Opciones* y se asignan a platos. La selección obligatoria se valida.
5. **Cálculo automático.** El servidor calcula por orden:
   - `subtotal` = Σ (precio + Σ deltas de opciones) × cantidad
   - `IVA` = subtotal × `tax_rate%`
   - `propina` = subtotal × `tip_rate%` (puede sobreescribirse al cobrar)
   - `total` = subtotal + IVA + propina
   - **Redondeo monetario a 2 decimales** (centavos) para que “Exacto” coincida con el servidor.
6. **Tiempo real.** Al crear/actualizar/pagar, el servidor emite eventos **SSE**. Meseros ven estado; cocina ve nuevas órdenes; caja ve cambios. Respaldo por **sondeo cada 30 s**.
7. **Estados de cocina.** `pending` (nueva) → `preparing` (preparando) → `ready` (lista) → `paid`. `cancelled` = anulada. Al pasar a `ready`, se notifica al mesero (pantalla + sonido + notificación del navegador).
8. **Cobro.** Caja/admin. Métodos:
   - **Efectivo:** monto recibido, **cálculo de cambio**, atajos de moneda, botón “Exacto”. No permite monto menor al total.
   - **Tarjeta:** referencia opcional. **Transferencia:** referencia opcional.
   - Propina editable. Al cobrar: `status='paid'`, registra pago, genera **recibo numerado `R-ORD-xxxx`**.
9. **Recibo.** HTML imprimible **80/58 mm**, datos del restaurante (nombre, teléfono, dirección), código, mesa, mesero, platos con opciones, IVA, propina, total, método, **QR** (URL/JSON verificable), branding. **Imprimir** (botón incluye token) y **enviar por correo** (SMTP).
10. **Reportes.** Agregados por periodo sobre órdenes `paid`. **CSV** descargable.
11. **Persistencia.** Todo en **SQLite** local (`data/sysrest.db`). Menú, usuarios, ajustes, órdenes, pagos, recibos, auditoría.
12. **Backups.** Copia consistente con `VACUUM INTO`. Restore con respaldo automático `sysrest-pre-restore-*.db`.

---

## 🧩 Módulos

| Módulo | Ruta | Función |
|---|---|---|
| 🧾 **Caja / POS** | `/` (o `/caja`) | Ticket, cobro, recibos, menú, reportes, ajustes, backups |
| 🧑‍🍳 **Meseros** | `/mesero` | Login, mesas, pedidos, opciones, estado, avisos |
| 🔥 **Cocina** | `/cocina` | KDS 3 columnas, estados, sonido, notificaciones |
| ⚙️ **Ajustes** | `/ajustes` | (En caja) datos, IVA/propina, correo, usuarios, backups, seguridad |
| 🔐 **Login** | `/login.html` | Acceso admin/mesero |

---

## 🚀 Instalación

Requisitos: **Node.js 22+** (probado en **Node 26**).

```bash
cd sysrest
npm install
npm start
# o: ./start.sh
```

Abre en **http://localhost:3000**

| Página | URL local | Desde otro dispositivo (misma red) |
|---|---|---|
| 🧾 Caja | http://localhost:3000/ | `http://IP-DE-LA-PC:3000/` |
| 🧑‍🍳 Mesero | http://localhost:3000/mesero | `http://IP-DE-LA-PC:3000/mesero` |
| 🔥 Cocina | http://localhost:3000/cocina | `http://IP-DE-LA-PC:3000/cocina` |
| ⚙️ Ajustes | http://localhost:3000/ajustes | `http://IP-DE-LA-PC:3000/ajustes` |

IP de la PC: `hostname -I` (Linux) · `ipconfig` (Windows). Escucha en `0.0.0.0`.

### `start.sh`

```bash
./start.sh            # inicia; si ya corre, avisa
./start.sh --restart  # reinicia
PORT=3001 ./start.sh  # otro puerto
```

### Credenciales iniciales

| Usuario | Contraseña | Rol |
|---|---|---|
| `admin` | `admin123` | Administrador |

> ⚠️ Cambia la contraseña en *Ajustes → Seguridad*. Crea meseros en *Ajustes → Usuarios*.

---

## 📆 Uso diario

1. **Caja PC** abre `/`. **Meseros** abren `/mesero`. **Cocina** abre `/cocina`.
2. Mesero toma pedidos → cocina prepara → “Orden lista” → mesero sirve → caja cobra.
3. Cierre del día en **Reportes → Diario**. Exporta **CSV**. Haz **Backup**.

---

## 🧾 Caja / POS

- **Ticket** en vivo (platos, opciones, totales). Editar cantidades / quitar.
- **Cobro:** efectivo con cambio, tarjeta, transferencia. Propina editable.
- **Recibo:** ver, imprimir, email. **Anular** orden. **Órdenes** abiertas/pagadas.
- **Menú admin** (ver Menú). **Reportes**. **Ajustes**.

---

## 🧑‍🍳 Meseros

- Login obligatorio. **Mesa** o para llevar.
- **Catálogo** con imágenes y categorías. **Opciones** por plato. Cantidades + notas.
- **Enviar a cocina.** **Mis órdenes** con estado. **Aviso “Orden lista”** (sonido + notificación + pantalla).
- Botón **🔔 Activar avisos** (permiso de notificaciones). UI móvil simple, tonos claros.

---

## 🔥 Cocina (KDS)

- **3 columnas:** Nuevas / Preparando / Listas.
- Acciones: **Empezar preparación**, **Orden lista**. Sonido. Tiempo transcurrido.
- **Tiempo real** SSE + sondeo 30 s. Indicador de conexión.

---

## 🍽️ Menú

- **Platos (CRUD):** nombre, descripción, precio, categoría, **imagen** (subida), activo.
- **Categorías (CRUD).** **Opciones (CRUD):** grupos + elecciones con **precio extra**, obligatorio; asignar grupos a platos. **Mesas (CRUD).**
- Semillas: categorías Pupusas/Comidas/Bebidas/Postres, 9 platos, grupos de pupusa/tamal, 10 mesas.

---

## 🧾 Recibos

- **Formato térmico 80/58 mm.** Datos del restaurante, **QR**, IVA, propina, total, método, número `R-ORD-xxxx`.
- **Imprimir** (diálogo del navegador) + auto-imprimir. Cualquier impresora. `?token=` para la ventana.
- **Correo** (`POST /api/orders/:id/email-receipt`). Branding `Sysrest · power by agdala 2026 · agdala.sv@gmail.com`.

---

## 📧 Correo (SMTP)

*Ajustes → Correo*. `smtp_host`, `smtp_port`, `smtp_secure`, `smtp_user`, `smtp_pass`, `mail_from`, `restaurant_email`.
Si no hay SMTP, el envío responde *“SMTP no configurado…”*. La contraseña SMTP **nunca** se devuelve al navegador.

---

## 📊 Reportes

**Periodos:** `daily`, `weekly`, `biweekly` (quincenal), `monthly`; offset para navegar.

Métricas: órdenes, total vendido, subtotal, IVA, propina, ticket promedio, **métodos de pago**, **ventas por mesero**, **platos top**, **por día**. **CSV** descargable (`GET /api/reports/export/csv/:period?...&token=`).

---

## ⚙️ Ajustes

`restaurant_name`, `phone`, `address`, `tax_rate` (IVA %, default 13), `tip_rate` (default 10), `currency` (`$`), `timezone`, `receipt_width` (80/58), `receipt_footer`, `show_qr`, QR + SMTP. **Cambiar contraseña admin.** **Usuarios.** **Backup/restore.**

---

## 👥 Usuarios y roles

- **admin:** caja, menú, pagos, recibos, reportes, ajustes, backups, anular.
- **waiter:** solo pedidos propios (no cobra, no reportes, no ajustes, no menú, no backups).
- Contraseñas **bcrypt**. **JWT** 12 h. `Authorization: Bearer`. `?token=` para impresión/CSV/SSE.
- Default: `admin`/`admin123`. Crear meseros en Ajustes. No se puede borrar al último admin activo.

---

## 💾 Backup y restore

*Ajustes → Backup.* **Crear** `sysrest-backup-*.db` (SQLite consistente `VACUUM INTO`), **listar**, **descargar**, **restaurar** (respaldo `sysrest-pre-restore-*.db` automático), **borrar**. Carpeta `backups/`. Manual: copiar `data/sysrest.db`.

API: `/api/settings/backups*`. (`/api/settings/backup` compat.)

---

## 🏗️ Arquitectura y tecnología

**Node.js 22+ + Express 4.** Frontend **HTML5 + CSS + JS** (sin build). Sin sqlite3 nativo.

| Necesidad | Tecnología |
|---|---|
| BD | **node:sqlite** `DatabaseSync` (WAL) |
| Auth | **bcryptjs** + **jsonwebtoken** |
| QR | **qrcode** |
| Correo | **nodemailer** |
| Upload | **multer** |
| Realtime | **SSE** `/api/orders/events` |

---

## 🔌 API REST

Base `/api`. Auth `Authorization: Bearer <jwt>` (o `?token=`).

- `POST /api/auth/login` · `GET /api/auth/me`
- `GET /api/health`
- Menú `/api/menu/*`: `items`, `categories`, `option-groups`, `tables`, `upload`, `item/:id`, `option-groups`...
- Órdenes `/api/orders/*`: `POST /`, `GET /`, `GET /:id`, `PATCH /:id/status`, `POST /:id/pay`, `POST /:id/void`, `GET /:id/receipt`, `GET /:id/receipt-data`, `POST /:id/email-receipt`, `GET /events`.
- Ajustes `/api/settings/*`: `GET/PUT`, `POST /admin-password`, `users`, `backups*`, `backup`.
- Reportes `/api/reports/*`: `GET /:period`, `GET /export/csv/:period`, `GET /periods`.

Permisos: `adminOnly`. Estados pedido `pending|preparing|ready|paid|cancelled`. Pago `cash|card|transfer`.

---

## 📡 Tiempo real (SSE)

`GET /api/orders/events?token=<jwt>`. Eventos `order:new`, `order:update`, `order:ready`, `order:paid`. Respaldo sondeo 30 s. Reconexión automática. `?token=` para ventana nueva/CSV.

---

## 📁 Estructura del proyecto

```
sysrest/
├── server.js               # Express + páginas + SSE
├── src/
│   ├── db.js               # SQLite (node:sqlite), schema, seeds
│   ├── auth.js             # JWT + roles
│   ├── receipt.js          # recibo térmico + QR
│   ├── mailer.js           # SMTP
│   ├── backup.js           # backup/restore
│   └── routes/             # auth, menu, orders, settings, reports
├── public/                 # caja, mesero, cocina, ajustes, login + css/js
├── images/                 # capturas caja/mesero/cocina + video.mp4
├── docs/                   # GitHub Pages (landing con efectos) + imágenes
├── data/sysrest.db         # base de datos
├── uploads/                # imágenes de menú
├── backups/                # respaldos
├── test/e2e.js             # 39 pruebas
├── start.sh · sysrest.service · README.md · package.json
```

---

## 🗄️ Datos y persistencia

SQLite local `data/sysrest.db`. Tablas: `settings`, `users`, `categories`, `menu_items`, `option_groups`, `option_choices`, `item_option_groups`, `dining_tables`, `orders`, `order_items`, `order_item_options`, `payments`, `receipts`, `audit_log`. `data/`, `backups/`, `uploads/` no se versionan.

---

## 🛡️ Seguridad

bcrypt · JWT firmado · roles · `?token=` · SMTP no expuesto · anti-CSRF por SPA · auditoría · respaldo pre-restore · `.gitignore`. Para internet: **HTTPS** + proxy inverso (Nginx/Caddy).

---

## 🖥️ Inicio automático (systemd)

Ver `sysrest.service`. Copiar a `/etc/systemd/system/sysrest.service`, ajustar `WorkingDirectory` y `User`, `systemctl enable --now sysrest`.

---

## 🧪 Pruebas

```bash
# terminal 1
PORT=3111 node server.js
# terminal 2
node test/e2e.js
```

**39/39**: login, roles, opciones, órdenes, cocina, efectivo/tarjeta, efectivo insuficiente, QR, reportes 4, CSV, settings, backup, menú CRUD, imagen, SSE. Sin regresiones.

---

## 🚢 Producción

`NODE_ENV=production`, `SYSREST_SECRET="clave-larga"`, `PORT=3000`, HTTPS, backups diarios, persistir `data/`, `SYSREST_DB`. No versionar secretos.

---

## ❓ FAQ

- **¿Internet?** No. Local. Correo opcional.
- **¿Meseros instalan app?** No. Web en tablet/celular (misma Wi-Fi).
- **¿Cobro?** Efectivo con cambio, tarjeta, transferencia. QR + email.
- **¿Recibo corte?** 80/58 mm + diálogo. Cualquier impresora.
- **¿IVA/propina?** Ajustes %. Auto. Propina editable.
- **¿Opciones?** Grupos con precio extra (pupusas). Editable.
- **¿Reportes?** Diario/semanal/quincenal/mensual + CSV.
- **¿Backup?** Ajustes → Backup. Pre-restore automático.
- **¿Editar menú?** Caja → Menú. CRUD + imágenes.
- **¿Idioma?** Español. Tonos claros. Simple.

---

## ☕ Soporte / contacto

**Desarrollado por Agdala · 2026** · `power by agdala 2026`
📧 **agdala.sv@gmail.com** · **Invítame a una taza de café**

---

*Sysrest · power by agdala 2026*
