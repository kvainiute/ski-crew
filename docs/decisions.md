# Decision log

Short entries: what was decided, why, and the alternatives considered.

## 2026-12-16: Monorepo with server, iOS app and tools

- **What:** one repository holding `server/`, `ios/`, `tools/` and `docs/`.
- **Why:** the WebSocket protocol is shared between the Swift and TypeScript sides, so keeping `docs/protocol.md` next to both makes drift visible in a single diff.
- **Alternatives:** separate repos per component (protocol changes split across repositories and PRs).

## 2026-12-16: Plain WebSockets instead of Socket.IO

- **What:** the server uses `@nestjs/platform-ws` (the `ws` library) with a small JSON protocol defined in `docs/protocol.md`.
- **Why:** the iOS app can use Apple's built-in `URLSessionWebSocketTask` with no client library. Reconnects, acks and replay are handled explicitly by the protocol, which is the part that needs to be correct on bad networks anyway.
- **Alternatives:** Socket.IO (rooms, automatic reconnect and acks built in, but needs a third-party Swift client and its own framing on top of WebSockets); Server-Sent Events plus REST for uploads (simpler, but two channels to keep in sync).

## 2026-12-16: zod for message validation

- **What:** every incoming WebSocket message and REST body is parsed with a zod schema. WebSocket messages use a discriminated union on `type`.
- **Why:** one schema gives both the runtime check and the TypeScript type (`z.infer`), so they cannot drift. Discriminated unions map directly onto the `type` field, and error paths (`points[3].lat`) are precise enough to log.
- **Alternatives:** class-validator with DTO classes (the NestJS default; works well with `ValidationPipe` for REST, but needs a class per message and manual wiring for WebSocket payloads).

## 2026-12-16: Pistes in PostGIS, Alps only, resort detected from location

- **What:** OpenSkiMap ski areas, runs and lifts are imported into PostGIS tables (`ski_area`, `piste_feature`) for the Alps bounding box (lat 43.5 to 48.5, lon 5.0 to 16.5). The app calls `GET /resorts/nearby` with its location, then fetches and caches `GET /resorts/:id/pistes`.
- **Why:** no resort is hardcoded, and lift or run detection can use spatial queries (`ST_DWithin`) on the same tables. The Alps cover the main use case while keeping the database small enough for a small VPS.
- **Alternatives:** GeoJSON files on disk per resort (simplest to serve, but needs a resort chosen in advance and a second copy for detection); importing the whole world (no region limit, but several GB of data for little benefit).
- **Consequence:** the phone must fetch pistes while it has signal. It caches them per ski area, so the map works offline afterwards.

## 2026-12-16: Token hashing with SHA-256

- **What:** member tokens are 32 random bytes (base64url). The database stores only their SHA-256 hash.
- **Why:** the token has 256 bits of entropy, so brute-forcing a leaked hash is infeasible and a slow hash adds nothing. SHA-256 keeps the check on every reconnect cheap.
- **Alternatives:** bcrypt or argon2 (designed for low-entropy passwords; slower for no gain here); JWTs (stateless, but cannot be revoked when a device rejoins without a denylist).

## 2026-12-16: One member per device per crew, no rejoin

- **What:** `POST /crews/join` with a `deviceId` that is already in the crew returns `409`. The app reuses the member token in its Keychain, which survives reinstalls. Token replacement goes through `POST /members/me/token`, which requires the current token.
- **Why:** a rejoin that returns the existing member for a known `deviceId` would let anyone with the join code and that `deviceId` take over the member and lock the real phone out. Keychain persistence already covers the reinstall case, so `seq` continues without gaps.
- **Alternatives:** rejoin by `deviceId` issuing a new token (convenient, but a takeover path); a new member per join (no takeover risk, but one person's track splits across members).

## 2026-12-16: Crew owner token

- **What:** `POST /crews` returns an owner token that can lock the crew to new joins, rotate the join code and remove members. Removing a member deletes their points and closes their sockets.
- **Why:** the join code is the only gate to the crew's live locations. Locking the crew once everyone has joined, and being able to evict someone, limits the damage of a shared or guessed code without adding user accounts.
- **Alternatives:** join approval by an existing member (stronger, but more UI and a blocking flow at the bottom of a lift); expiring join codes only (simpler, but no way to remove someone who already joined).

## 2026-12-16: Rate limits and WebSocket limits

- **What:** REST rate limits per IP with `@nestjs/throttler` (5 crew creations and 10 joins per minute). WebSocket: `hello` within 10 s, 256 KB frames, 20 messages per second per connection, 20 connections per IP.
- **Why:** with rate-limited joins, guessing a 6-character code from a 31-character alphabet (about 900 million combinations) is impractical. The WebSocket limits stop unauthenticated or misbehaving clients from holding resources. Real traffic stays far below every limit: a full 200-point batch is about 30 KB.
- **Alternatives:** rate limiting only at the reverse proxy (Caddy needs a plugin for it, and the app would not see the limit in its own logs); longer join codes instead of rate limits (harder to type on a phone with gloves).

## 2026-12-16: No positions or secrets in logs

- **What:** pino redacts tokens and `Authorization` headers. Lat/lon are never logged, including `/resorts/nearby` queries. Logs identify events by member id, crew id and seq range.
- **Why:** logs are copied, shipped and kept longer than the data they describe. Location history is personal data and is already subject to a 90-day retention rule in the database; logs should not become a second, unmanaged copy.
- **Alternatives:** logging positions at debug level only (easy to switch on in production by accident).

## 2026-12-16: One batch in flight at a time

- **What:** the phone sends one `points` batch and waits for its `ack` before sending the next.
- **Why:** the queue only ever deletes a contiguous prefix, which keeps the client logic simple and the order on the server predictable. With batches of up to 200 points, throughput is not a concern even after a long offline period.
- **Alternatives:** pipelining several batches (faster catch-up, but acks can arrive out of order and partial failures are harder to reason about).

## 2026-12-16: PostGIS image built from the official postgres image

- **What:** `db/Dockerfile` starts from `postgres:17-bookworm` and installs `postgresql-17-postgis-3` from the PostgreSQL project's apt repository, which the official image already configures.
- **Why:** the `postgis/postgis` images are published for amd64 only. On Apple Silicon they need emulation, which makes spatial imports slow. The official `postgres` image is multi-arch, so the same Dockerfile runs natively on arm64 development machines and amd64 servers.
- **Alternatives:** `postgis/postgis` with `platform: linux/amd64` (one line, but emulated and slow); community multi-arch PostGIS images (third-party maintainer for the database image).

## 2026-12-16: Server configuration and logging

- **What:** environment variables are parsed once at startup with a zod schema and passed into `AppModule.forRoot(env)`. Logs go through `nestjs-pino` as one JSON line per event. HTTP request logs record method, path and status only.
- **Why:** invalid configuration fails at startup with a readable error instead of at first use. Logging the path without the query string and without headers keeps tokens and positions out of logs by construction rather than by redaction lists.
- **Alternatives:** `@nestjs/config` (another package for what a 20-line schema does); pino's default request serializer (logs full URLs and all headers).

## 2026-12-17: Hand-written migrations, run on server start

- **What:** migrations are written as SQL in TypeORM migration classes, listed explicitly in `database-options.ts`, and applied by the server at startup (`migrationsRun: true`). npm scripts run or revert them by hand.
- **Why:** PostGIS columns, generated columns and check constraints are clearer in SQL than in what TypeORM's generator produces. Running at startup keeps a single-server deploy to one step. An explicit migration list works the same in the compiled build and in tests, without file globs.
- **Alternatives:** `migration:generate` from entity diffs (fast to start, but noisy output and weak PostGIS support); a separate migration step in the deploy (needed once there are several server instances).

## 2026-12-17: Database-level constraints mirror the protocol

- **What:** the schema repeats key validation rules as `CHECK` constraints (lat/lon ranges, `seq >= 1`, non-negative speed and accuracy, colour format, run difficulty values), and enforces one member per device per crew with a unique constraint.
- **Why:** zod validation at the edge is the first line, but the database is the last one. A bug in a later code path, a manual fix or an import script cannot store a point the protocol would reject.
- **Alternatives:** validation in application code only (less duplication, but no protection against paths that skip it).

## 2026-12-17: Point geography as a generated column

- **What:** `point.geog` is `GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED`.
- **Why:** lat and lon stay plain columns for simple reads and inserts, while spatial queries for lift and run detection get a geography value that can never disagree with them.
- **Alternatives:** computing the geography in every query (repeated and unindexable); setting it in application code on insert (can drift from lat/lon).

## 2026-12-17: Piste features linked to ski areas many-to-many

- **What:** a `piste_feature_ski_area` join table instead of a `ski_area_id` column on `piste_feature`.
- **Why:** OpenSkiMap lists every ski area a run or lift belongs to. Overlapping areas (a local area inside a larger regional pass) share features, so a single foreign key would drop them from one of the areas.
- **Alternatives:** a single `ski_area_id` taking the first area (simpler, but pistes go missing from the map in overlapping areas).

## 2026-12-17: Bearer token guards for members and crew owners

- **What:** `MemberAuthGuard` and `OwnerAuthGuard` read `Authorization: Bearer <token>`, check the format, hash it and look up the member or crew by hash. The owner guard also requires the token's crew to match `:crewId` in the path (`403` otherwise). Malformed, unknown and replaced tokens all get the same `401`.
- **Why:** lookups by hash use the unique index, so there is no per-request scan and no token comparison in application code to get wrong. One response for every bad token gives no hint whether a token once existed.
- **Alternatives:** Passport strategies (more indirection for two simple guards); signed JWTs (no lookup, but cannot be revoked on rotation, leave or removal without a denylist).

## 2026-12-17: In-memory rate limits keyed by client IP

- **What:** `@nestjs/throttler` as a global guard with in-memory storage: 60 requests per minute per IP by default, 5 for `POST /crews` and 10 for `POST /crews/join`. `/health` is exempt. Behind Caddy, `TRUST_PROXY_HOPS=1` makes Express take the client IP from `X-Forwarded-For`.
- **Why:** a single server instance needs no shared store. The global guard runs before the auth guards, so guessing owner or member tokens is limited too.
- **Alternatives:** Redis-backed throttler storage (needed with several instances, extra container now); limits at the reverse proxy only (see the earlier rate limit entry).

## 2026-12-17: WebSocket gateway on Nest's WsAdapter with a protocol-aware parser

- **What:** the gateway uses `@nestjs/platform-ws` with a custom `messageParser` that maps `{ type, ... }` messages onto Nest's `{ event, data }` routing, and routes invalid JSON and unknown types to handlers of their own. The adapter runs with `maxConcurrentMessages: 1`, `maxPayload: 256 KB` and graceful shutdown (close `1001` with a 5 s grace period).
- **Why:** keeps the wire format from `docs/protocol.md` while using Nest's handler routing, backpressure handling and shutdown. One message at a time per connection keeps `hello` before `points` and acks in order. Bad frames get an `error` reply instead of being dropped silently, which the default adapter would do.
- **Alternatives:** a raw `ws` server attached to the HTTP server's `upgrade` event (full control, but reimplements backpressure and shutdown); Nest's default `{ event, data }` format (would leak a framework detail into the Swift client).

## 2026-12-17: In-process connection registry and crew events

- **What:** the gateway keeps open connections in memory, keyed by socket, with the bound member and crew. REST endpoints publish `memberJoined`, `memberLeft` and `memberTokenReplaced` on an in-process `EventEmitter`; the gateway broadcasts and closes sockets in response.
- **Why:** a single server instance needs no message bus. The emitter keeps the crews module unaware of WebSockets, so REST and realtime code do not import each other.
- **Alternatives:** Postgres `LISTEN/NOTIFY` or Redis pub/sub (required once there are several server instances); `@nestjs/event-emitter` (decorators on top of the same mechanism, one more package).

## 2026-12-17: Batch insert through the query builder, returning new seqs

- **What:** a `points` batch is one multi-row insert built with TypeORM's query builder, using `orIgnore()` (`ON CONFLICT DO NOTHING`) and `returning(['seq'])`. The newly inserted points are then loaded as entities by `seq` for the `update` broadcast. The ack goes out after the insert commits. Queries go through repositories and the query builder, not raw SQL strings.
- **Why:** one insert statement for up to 200 points, atomic per batch. The returned `seq` values say exactly which points were new, so duplicates from a resend are acked but never re-broadcast. Loading them as entities keeps column mapping and types in one place (the entity) instead of hand-mapped result rows.
- **Alternatives:** a raw `INSERT ... SELECT FROM unnest(...) RETURNING ...` (one round trip fewer, but untyped rows and SQL strings in services); one insert per point (200 round trips).

## 2026-12-17: WebSocket gateway exempt from the HTTP throttler

- **What:** the global `ThrottlerGuard` is skipped on the gateway with `@SkipThrottle()`.
- **Why:** the guard is written for HTTP requests and crashes on WebSocket frames without a body. WebSockets have their own limits (hello timeout, message rate, connections per IP, frame size) in the gateway.
- **Alternatives:** applying the throttler as a per-controller guard on REST only (every new controller would need to remember it).
