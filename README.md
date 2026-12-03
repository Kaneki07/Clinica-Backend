# Clínica Dr. Francisco Hidalgo — Backend

API REST para el sistema interno de gestión de citas médicas. Administra
cuentas por rol, pacientes, agenda, disponibilidad de doctores y notificaciones
entre doctores y recepción.

## Stack

- **Node.js 20+** y **TypeScript**.
- **Fastify 5** como servidor HTTP.
- **Prisma 6.19.3** (versión fijada para evitar conflictos de desarrollo).
- **PostgreSQL** (Prisma Postgres o cualquier instancia compatible).
- **JWT** en cookie `httpOnly` con `@fastify/jwt`.
- **bcryptjs** para el hash de contraseñas.
- **CORS** con credenciales para el frontend en `http://localhost:4321`.
- **Helmet** y **rate limit** para endurecer la API.

## Inicio rápido

```bash
npm install
copy .env.example .env
npm run db:migrate
npm run db:seed
npm run dev
```

Antes de ejecutar `npm run db:migrate`, configura `DATABASE_URL` con una base
PostgreSQL accesible. La API queda disponible en `http://localhost:4000/api` y
el health check en `http://localhost:4000/api/health`.

> En PowerShell se usa `copy`; en bash/macOS/Linux, `cp .env.example .env`.
>
> `npm run db:migrate` aplica las migraciones incluidas en el repositorio y
> ejecuta el seed automáticamente. Si prefieres hacerlo por separado, usa
> `npm run db:deploy` y luego `npm run db:seed`.

### Cuentas privilegiadas iniciales

El seed ya **no crea** cuentas `jefe` ni `admin` y ya no usa variables
`SEED_ADMIN_*`. Las cuentas privilegiadas se crean una sola vez desde el
asistente privado del frontend (`/setup`) y sus contraseñas nunca pasan por
`.env` ni por la consola del servidor.

- El endpoint `POST /api/auth/setup` solo responde mientras no exista ninguna
  cuenta `jefe` o `admin`; después devuelve `409`.
- Al crear las cuentas se generan códigos de recuperación de un solo uso.
- El seed solo prepara configuración, especialidades y permisos por defecto.

En Render el seed se ejecuta automáticamente al arrancar (`start:prod`). Tras el
primer despliegue, entra a `/setup` desde el frontend y completa la
configuración. Cambia el secreto JWT antes de publicar en producción.

## Scripts

| Comando               | Descripción                                       |
| --------------------- | ------------------------------------------------- |
| `npm run dev`         | Servidor en modo desarrollo con recarga (tsx).    |
| `npm run build`       | Compila TypeScript a `dist/`.                     |
| `npm start`           | Ejecuta el build compilado.                       |
| `npm run start:prod`  | Migra, ejecuta el seed y arranca (Render).        |
| `npm run check`       | Verificación de tipos sin emitir archivos.        |
| `npm run db:migrate`  | Crea/aplica migraciones en desarrollo.            |
| `npm run db:deploy`   | Aplica migraciones existentes (producción).       |
| `npm run db:setup`    | Migra y ejecuta el seed en un solo paso.          |
| `npm run db:push`     | Sincroniza el esquema sin crear migración.        |
| `npm run db:seed`     | Prepara configuraci�n, especialidades y permisos. |
| `npm run db:studio`   | Abre Prisma Studio.                               |
| `npm run db:reset`    | Reinicia la base y vuelve a ejecutar el seed.     |

## Estructura

```text
Clinica-Backend/
├── prisma/
│   ├── schema.prisma       # Modelos User, Patient, Appointment...
│   ├── seed.ts             # Cuenta administrativa inicial
│   └── migrations/         # Migraciones PostgreSQL versionadas
├── src/
│   ├── app.ts              # Plugins, CORS, JWT, manejador de errores
│   ├── index.ts            # Arranque y cierre ordenado
│   ├── env.ts              # Variables de entorno
│   ├── lib/
│   │   ├── constants.ts    # Roles, estados y transiciones
│   │   ├── http-errors.ts  # Errores HTTP reutilizables
│   │   ├── prisma.ts       # Cliente Prisma singleton
│   │   ├── serializers.ts  # DTOs sin passwordHash y fechas YYYY-MM-DD
│   │   └── validation.ts   # Fechas, horas y edad
│   ├── routes/
│   │   ├── auth.routes.ts
│   │   ├── users.routes.ts
│   │   ├── doctors.routes.ts
│   │   ├── patients.routes.ts
│   │   ├── appointments.routes.ts
│   │   └── notifications.routes.ts
│   └── types/fastify.d.ts  # Tipos de JWT y request.currentUser
└── docs/api.http           # Colección de peticiones de ejemplo
```

## Autenticación

1. `POST /api/auth/login` recibe `{ email, password }`.
2. Valida la contraseña con bcrypt y firma un JWT con `sub` y `role`.
3. Devuelve `{ user, token }` y establece la cookie `clinica_token`
   (`httpOnly`, `sameSite`, `secure` según `.env`).
4. El frontend usa `credentials: 'include'`; no necesita manipular el token.
5. `POST /api/auth/logout` limpia la cookie. Envía `{}` como cuerpo JSON.
6. `GET /api/auth/me` devuelve `{ user }` y valida que la cuenta siga activa.

Cada ruta protegida vuelve a consultar el usuario en la base de datos, por lo
que desactivar una cuenta invalida su acceso de inmediato.

## Roles y permisos

| Rol        | Capacidades                                                                 |
| ---------- | --------------------------------------------------------------------------- |
| `admin`    | Todo: cuentas, pacientes, citas, eliminación, notificaciones y estados.     |
| `doctor`   | Ver agenda/pacientes, ordenar su cola, disponibilidad propia, avisos.       |
| `recepcion`| Registrar pacientes, confirmar asistencia, pasar a sala, ver avisos.        |

- Solo `admin` crea cuentas y registra/elimina citas.
- Solo `admin` y `recepcion` registran pacientes.
- Un doctor solo cambia su propia disponibilidad.
- Las notificaciones de un doctor solo las ve él; recepción y admin ven todas.
- Las transiciones de estado están validadas:
  `pendiente → confirmada → en_sala → atendida`, con cancelación o
  `no_asistio` desde estados activos.

## Endpoints

Base: `/api`. Todas las respuestas son JSON salvo los `204 No Content`.

### Autenticación

| Método | Ruta                          | Acceso        | Descripción                                   |
| ------ | ----------------------------- | ------------- | --------------------------------------------- |
| POST   | `/auth/login`                 | Público       | Inicia sesión y crea la cookie                |
| POST   | `/auth/logout`                | Público       | Limpia la cookie                              |
| GET    | `/auth/me`                    | Autenticado   | Usuario de la sesión                          |
| GET    | `/auth/setup/status`          | Público       | Indica si falta la configuración inicial      |
| POST   | `/auth/setup`                 | Público*      | Crea jefe/administrador solo una vez          |
| POST   | `/auth/recover`               | Público       | Cambia contraseña con código de recuperación  |
| POST   | `/auth/recovery-requests`     | Público       | Registra solicitud sin código                 |
| GET    | `/auth/recovery-requests`     | Jefe          | Lista solicitudes pendientes                  |
| PATCH  | `/auth/recovery-requests/:id` | Jefe          | Aprueba o rechaza una solicitud               |
| POST   | `/auth/change-password`       | Autenticado   | Cambia la contraseña temporal                 |
| GET    | `/health`                     | Público       | Estado del servicio                           |

\* Solo mientras no exista ninguna cuenta `jefe` o `admin`.

### Cuentas y doctores

| Método | Ruta                       | Acceso                  | Descripción                       |
| ------ | -------------------------- | ----------------------- | --------------------------------- |
| GET    | `/users`                   | Admin                   | Lista todas las cuentas           |
| POST   | `/users`                   | Admin                   | Crea doctor o recepción           |
| PATCH  | `/users/:id`               | Admin                   | Activa/desactiva una cuenta       |
| GET    | `/doctors`                 | Autenticado             | Lista doctores activos            |
| GET    | `/doctors/status`          | Autenticado             | Disponibilidad de doctores        |
| PATCH  | `/doctors/:id/status`      | Doctor propio / Admin / Recepción | Cambia disponibilidad    |

### Pacientes

| Método | Ruta              | Acceso            | Descripción                    |
| ------ | ----------------- | ----------------- | ------------------------------ |
| GET    | `/patients`       | Autenticado       | Lista pacientes                |
| POST   | `/patients`       | Admin / Recepción | Registra paciente              |
| DELETE | `/patients/:id`   | Admin             | Elimina paciente y sus citas   |

### Citas

| Método | Ruta                          | Acceso            | Descripción                          |
| ------ | ----------------------------- | ----------------- | ------------------------------------ |
| GET    | `/appointments`               | Autenticado       | Lista citas (filtros opcionales)     |
| POST   | `/appointments`               | Admin             | Registra una cita                    |
| PATCH  | `/appointments/:id`           | Autenticado       | Cambia el estado                     |
| PATCH  | `/appointments/:id/order`     | Admin / Doctor    | Sube o baja el turno                 |
| DELETE | `/appointments/:id`           | Admin             | Elimina la cita                      |

Filtros de `GET /appointments`: `?date=YYYY-MM-DD`, `?doctorId=...`,
`?status=pendiente|confirmada|en_sala|atendida|cancelada|no_asistio`.

### Notificaciones

| Método | Ruta                        | Acceso          | Descripción                          |
| ------ | --------------------------- | --------------- | ------------------------------------ |
| GET    | `/notifications`            | Autenticado     | Doctor: propias. Admin/Recepción: todas |
| POST   | `/notifications`            | Admin / Doctor  | Crea aviso para recepción            |
| PATCH  | `/notifications/read-all`   | Autenticado     | Marca todas como leídas              |
| PATCH  | `/notifications/:id`        | Autenticado     | Marca una como leída                 |

## Formatos de datos

- Fechas de agenda y nacimiento: `YYYY-MM-DD`.
- Hora de cita: `HH:mm` (24 horas).
- Fechas de creación/actualización: ISO 8601.
- `passwordHash` nunca se expone en las respuestas.
- Los campos opcionales vacíos se omiten o se devuelven como `null` según el
  modelo (`birthDate` usa `null`).

## CORS y cookies

El frontend de desarrollo corre en `http://localhost:4321`:

```env
CORS_ORIGIN="http://localhost:4321"
COOKIE_SECURE=false
COOKIE_SAME_SITE="lax"
```

Para varios orígenes:

```env
CORS_ORIGIN="http://localhost:4321,https://clinica.example.com"
```

En producción con HTTPS y frontend en otro dominio:

```env
COOKIE_SECURE=true
COOKIE_SAME_SITE="none"
```

`Access-Control-Allow-Credentials` se activa automáticamente; por eso el origen
no puede ser `*`.

## Base de datos

El proyecto usa **PostgreSQL** en desarrollo y producción. Configura
`DATABASE_URL` en tu `.env`:

```env
DATABASE_URL="postgresql://usuario:clave@host:5432/clinica?schema=public"
```

Si usas Prisma Postgres, copia la cadena que empieza por `postgres://` y que
termina en `?sslmode=require`.

### Migraciones y seed

```bash
# Aplicar las migraciones versionadas (producción)
npm run db:deploy

# Preparar configuraci�n y especialidades
npm run db:seed

# Ambos pasos juntos
npm run db:setup
```

En desarrollo, `npm run db:migrate` crea nuevas migraciones a partir de los
cambios en `prisma/schema.prisma` y ejecuta el seed.

## Despliegue en Render

1. Crea una base **PostgreSQL** en Render (o un Prisma Postgres) y copia su
   `Internal Database URL` si el backend también está en Render.
2. Crea un **Web Service** apuntando a este repositorio con:
   - **Build Command**: `npm ci && npm run build`
   - **Start Command**: `npm run start:prod`
   - **Health Check Path**: `/api/health`
3. Configura las variables de entorno en el panel de Render (ver tabla abajo).
4. El seed se ejecuta automáticamente en cada arranque (`start:prod`): prepara
   configuración y especialidades, pero **no crea cuentas privilegiadas**.
   Después del primer despliegue, entra a `/setup` desde el frontend y crea el
   jefe y el administrador una sola vez.

> En el plan gratuito el servicio se suspende por inactividad. La primera
> petición puede tardar ~50 s o fallar con CORS/404 mientras despierta. Usa un
> ping externo (UptimeRobot, cron-job.org) cada 10 minutos o una instancia paga
> para evitarlo.

> Las herramientas de build y seed (`typescript`, `@types/node`, `tsx`) están
> en `dependencies` para que Render las instale aunque `NODE_ENV=production`
> omita las `devDependencies`.

### Variables de entorno en Render

| Variable              | Valor                                                                 |
| --------------------- | --------------------------------------------------------------------- |
| `NODE_ENV`            | `production`                                                          |
| `HOST`                | `0.0.0.0`                                                             |
| `PORT`                | No la definas: Render la inyecta automáticamente                      |
| `DATABASE_URL`        | Connection string de PostgreSQL                                       |
| `JWT_SECRET`          | Cadena aleatoria larga (mínimo 32 caracteres)                         |
| `JWT_EXPIRES_IN`      | `8h`                                                                  |
| `COOKIE_NAME`         | `clinica_token`                                                       |
| `COOKIE_SECURE`       | `true`                                                                |
| `COOKIE_SAME_SITE`    | `none` si el frontend está en otro dominio                            |
| `CORS_ORIGIN`         | Dominio exacto del frontend, p. ej. `https://clinica-web.onrender.com` |

> No se requieren variables `SEED_ADMIN_*`. Las cuentas privilegiadas se crean
> desde `/setup` del frontend una sola vez.

Si backend y frontend comparten dominio puedes usar `COOKIE_SAME_SITE="lax"`.
Con dominios distintos (lo habitual en Render) usa `none` y
`COOKIE_SECURE=true`, y en el frontend envía las peticiones con
`credentials: 'include'`.

> El archivo `render.yaml` incluye esta configuración como blueprint. Si lo
> usas, Render pedirá al crear el servicio los valores marcados como secretos.

Los campos de estado y rol son `String` con validación en la API; no requieren
tipos nativos de PostgreSQL.

## Pruebas rápidas

Con el servidor en marcha:

```bash
curl -i -c cookies.txt -X POST http://localhost:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"jefe@clinica.hidalgo","password":"LA_QUE_DEFINISTE_EN_SETUP"}'

curl -b cookies.txt http://localhost:4000/api/auth/me
curl -b cookies.txt http://localhost:4000/api/patients
```

En PowerShell:

```powershell
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
Invoke-RestMethod -Uri "http://localhost:4000/api/auth/login" -Method Post `
  -Body (@{ email = "jefe@clinica.hidalgo"; password = "LA_QUE_DEFINISTE_EN_SETUP" } | ConvertTo-Json) `
  -ContentType "application/json" -WebSession $session

Invoke-RestMethod -Uri "http://localhost:4000/api/auth/me" -WebSession $session
```

También puedes usar `docs/api.http` desde VS Code (extensión REST Client) o
IntelliJ.

## Seguridad y despliegue

- Cambia `JWT_SECRET` antes de publicar y completa `/setup` de inmediato.
- Usa HTTPS y `COOKIE_SECURE=true` en producción.
- Ajusta `CORS_ORIGIN` al dominio real del frontend.
- El login tiene rate limit (10 intentos por minuto por IP).
- El backend valida roles en cada endpoint; el guard del frontend es solo UX.
- `SameSite=Lax` protege contra CSRF en el escenario same-site. Si despliegas
  frontend y backend en sitios distintos con `SameSite=None`, agrega un token
  CSRF o cambia a autenticación por header `Authorization`.
- No subas `.env` al repositorio.
- Para producción: `npm run build` y `npm run start:prod` (migra y arranca).

### Nota sobre Prisma 6.19.3

La versión está fijada en **6.19.3** por compatibilidad con el entorno de
desarrollo. `npm audit` reporta una vulnerabilidad en `deepmerge-ts`, una
dependencia del CLI de Prisma; la corrección automática implica saltar a Prisma
7 (cambio mayor). No afecta al runtime de la API y se puede planificar la
actualización más adelante.

## Conexión con el frontend

En `Clinica-Frontend/.env`:

```env
PUBLIC_API_URL=http://localhost:4000/api
```

El frontend ya no contiene datos demo ni modo mock: todas las pantallas
consumen esta API. El CORS del backend debe incluir el origen del frontend
(`http://localhost:4321` en desarrollo).
