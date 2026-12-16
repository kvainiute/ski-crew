# Ski Crew

A native iPhone app that shows a ski group live on a 3D piste map, built to keep working with patchy mountain signal. NestJS server over plain WebSockets, Postgres/PostGIS, Docker.

- Protocol: [docs/protocol.md](docs/protocol.md)
- Decisions: [docs/decisions.md](docs/decisions.md)

## Running the server locally

Requirements: Docker Desktop, Node.js 24.

```bash
cp .env.example .env
```

Set `POSTGRES_PASSWORD` in `.env` (and change `DB_PORT` or `SERVER_PORT` if those ports are taken), then:

```bash
docker compose up --build
```

```bash
curl localhost:3000/health
```

### Server on the host with hot reload

Start only the database in Docker, then run the server with Node:

```bash
docker compose up -d db
```

```bash
cd server && cp .env.example .env && npm install && npm run start:dev
```

`server/.env` needs the same password as the root `.env`, and the `DB_PORT` you chose.

## Configuration

Server settings, read from the environment (see `.env.example` and `server/.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | required | Postgres connection string |
| `PORT` | `3000` | HTTP port inside the container |
| `LOG_LEVEL` | `info` | pino log level |
| `TRUST_PROXY_HOPS` | `0` | reverse proxies in front of the server; `1` behind Caddy, so rate limits use the real client IP |

## Database migrations

Migrations run automatically when the server starts. To run or revert them by hand from `server/` (uses `server/.env`):

```bash
npm run migration:run
```

```bash
npm run migration:revert
```

New migration file:

```bash
npx typeorm migration:create src/database/migrations/AddSomething
```

Then add the class to the `migrations` list in `src/database/database-options.ts`.
