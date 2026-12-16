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
