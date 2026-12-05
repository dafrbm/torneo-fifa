# Torneo FIFA

Gestor de torneo FIFA de 6 a 16 jugadores: inscripción abierta, Fase Suiza, fase de grupos y eliminación directa con sorteo de equipos del pool. Todos ven el mismo torneo en vivo; solo quien tiene el PIN de administrador puede modificarlo.

## Estructura

```
index.html        Aplicación completa (HTML, CSS y JS sin dependencias)
api/torneo.js     Función serverless: lee y guarda el estado en Upstash Redis
package.json      Metadatos; no hay dependencias que instalar
```

El estado del torneo es un único JSON guardado en Redis (`torneo:estado`) junto con un contador de versión (`torneo:version`). Cada escritura del administrador se valida contra la versión: si otra persona guardó antes, el servidor responde 409 y la app recarga la versión vigente.

## API

| Método | Cuerpo | Uso |
|---|---|---|
| `GET /api/torneo` | — | Devuelve `{ version, state }` |
| `POST /api/torneo` | `{ action: "inscribir", name, team, stars }` | Inscripción pública (solo si las inscripciones están abiertas y el torneo no ha empezado) |
| `POST /api/torneo` | `{ action: "login" }` + header `x-admin-pin` | Valida el PIN |
| `POST /api/torneo` | `{ action: "guardar", version, state }` + header `x-admin-pin` | Guarda el estado completo |

## Despliegue en Vercel (plan Hobby, gratis)

1. **Importar el repo.** En [vercel.com/new](https://vercel.com/new) elige este repositorio. No cambies nada en *Build settings*: no hay framework ni comando de build. Despliega.
2. **Conectar Redis.** En el proyecto: *Storage* → *Create Database* → **Upstash for Redis** (Marketplace) → plan gratuito → conéctalo al proyecto. Esto crea las variables `KV_REST_API_URL` y `KV_REST_API_TOKEN` (también se aceptan `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`).
3. **Definir el PIN.** *Settings* → *Environment Variables* → agrega `ADMIN_PIN` con un valor de al menos 6 caracteres para *Production*.
4. **Redesplegar.** *Deployments* → último despliegue → *Redeploy*, para que la función tome las variables nuevas.
5. Abre la URL, toca **Administrar**, ingresa el PIN y comparte el enlace con los jugadores.

Para cambiar el PIN, edita `ADMIN_PIN` y vuelve a desplegar; las sesiones con el PIN anterior quedan en modo lectura.

## Uso

- **Jugadores:** abren el enlace, se inscriben con su nombre y el equipo que postulan, y siguen tablas y cuadro en vivo (se actualiza cada 4 segundos).
- **Administrador:** abre o cierra inscripciones, corrige o quita inscritos, genera rondas, sortea equipos, registra marcadores y avanza de fase. Al cerrar la Fase Suiza las inscripciones se cierran solas.
- **Respaldo:** *Exportar JSON* copia el estado completo; *Importar JSON* (admin) lo restaura.

Si `index.html` se abre sin el servidor (por ejemplo, como archivo local), la app funciona en **modo local**: control total y guardado en el navegador.

## Desarrollo local

```
npm i -g vercel
vercel link
vercel env pull .env.local
vercel dev
```
