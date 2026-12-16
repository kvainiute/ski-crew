# Ski Crew

A native iPhone app that shows a ski group ("crew") live on a 3D piste map, built to keep working with patchy mountain signal. Backed by a NestJS server over plain WebSockets, run with Docker.

Core concerns: WebSockets, high-frequency UI updates, unreliable connections, containerised deployment.

---

## Conventions

- Work one milestone at a time, in order. Keep changes small and runnable.
- Prefer Apple's built-in frameworks and a small number of well-known dependencies.
- Never commit secrets. Config lives in git-ignored `.env` files, with a committed `.env.example`.
- Record each important technical decision in `docs/decisions.md` (what, why, alternatives).
- Docs, code and commit messages are neutral and product-focused.

---

## Scope

**In scope:** iPhone app (iOS 17+), NestJS server, Postgres/PostGIS, Docker Compose, deployment to a single VPS, a GPX replay test client.

**Out of scope:** Android, web frontend, App Store release (TestFlight only), user accounts beyond crew join codes, payments.

---

## Repository layout

```
ski-crew/
  CLAUDE.md
  docs/
    protocol.md        # WebSocket and REST contract (source of truth)
    decisions.md       # decision log
  db/                  # Postgres + PostGIS image
  server/              # NestJS app
  ios/                 # Xcode project (SwiftUI)
  tools/
    replay/            # Node script that replays a GPX file as a fake phone
    pistes/            # imports OpenSkiMap ski areas, runs and lifts into PostGIS
  docker-compose.yml
  docker-compose.prod.yml
  Caddyfile
```

---

## Tech stack

### iOS app (`ios/`)
- Swift, SwiftUI, deployment target **iOS 17**.
- **Location:** Core Location with `CLLocationUpdate.liveUpdates()` and `CLBackgroundActivitySession` for background recording. Background Modes capability with "Location updates". "Always" permission with a clear explanation screen.
- **Local storage:** SwiftData for the point queue and cached data (including pistes per ski area).
- **Networking:** `URLSessionWebSocketTask` for WebSockets, `URLSession` for REST, `NWPathMonitor` to react when the network comes back.
- **Secrets:** member token, owner token, `deviceId` and `seq` counter stored in the Keychain (see Security).
- **Map:** MapKit. Start with SwiftUI `Map` using `.mapStyle(.imagery(elevation: .realistic))` (or `.standard(elevation: .realistic)`). If drawing hundreds of piste lines or animating markers is slow, switch the map screen to `MKMapView` in a `UIViewRepresentable` (use `MKGeoJSONDecoder` for pistes). Decide early in Milestone 3 with a performance test and log the decision.
- Architecture: simple and readable. Small services (`LocationRecorder`, `PointQueue`, `CrewSocket`, `CrewStore`) owned by the app and injected into views. No heavy architecture frameworks.

### Server (`server/`)
- NestJS + TypeScript, TypeORM, **plain WebSockets** via `@nestjs/websockets` and `@nestjs/platform-ws` (not Socket.IO, so the iOS app can use Apple's built-in WebSocket client).
- Postgres 17 with PostGIS 3, built in `db/Dockerfile` from the official `postgres` image (multi-arch). Schema changes via TypeORM migrations, never `synchronize`.
- Every incoming WebSocket message validated with **zod** (discriminated union on `type`).
- Structured JSON logs via `nestjs-pino`, one line per event, with secrets redacted.
- REST rate limiting with `@nestjs/throttler`.
- Tests with Jest: protocol handling, idempotent inserts, lift/run detection.

### Tools
- `tools/pistes/`: streams the OpenSkiMap ski areas, runs and lifts exports (`stream-json`), keeps features inside the Alps bounding box (lat 43.5 to 48.5, lon 5.0 to 16.5) and upserts them into PostGIS.
- `tools/replay/`: replays a GPX track (`fast-xml-parser`) over WebSockets (`ws`) as a fake member.

### Infrastructure
- `docker-compose.yml` for local dev: `db` + `server`.
- `docker-compose.prod.yml` for the VPS: `db` + `server` + `caddy` (automatic HTTPS, so the app can use `wss://`). Hostname comes from env.
- Multi-stage server Dockerfile (build stage, then a small runtime image with only `dist/` and production dependencies).

---

## Data model (server)

- `crew`: id (uuid), name, join_code (short, unique, easy to type), owner_token_hash, locked (bool), created_at.
- `member`: id (uuid), crew_id, name, colour (hex), device_id, token_hash, created_at. Unique on `(crew_id, device_id)`.
- `point`: member_id, seq (bigint), recorded_at (timestamptz, from the phone), received_at (timestamptz, server time), lat, lon, altitude, speed (m/s, nullable), course (degrees, nullable), h_accuracy (m), v_accuracy (m, nullable), geog (geography point). Primary key on `(member_id, seq)`. Index on `(member_id, recorded_at)`. Deleted with the member.
- `ski_area`: id (OpenSkiMap id), name, country, geog (geography), GiST index.
- `piste_feature`: id (OpenSkiMap id), kind (`run` or `lift`), name, difficulty (runs only), lift_type (lifts only), geog (geography line), GiST index.
- `piste_feature_ski_area`: piste_feature_id, ski_area_id. Many-to-many, because OpenSkiMap assigns a feature to every ski area it belongs to.

Migrations are hand-written SQL in `server/src/database/migrations/` and run automatically when the server starts.

Tokens (member and owner): 32 random bytes, returned once, stored only as a SHA-256 hash.

---

## REST API

Full request and response shapes are in `docs/protocol.md`.

- `POST /crews` returns `{ crewId, joinCode, ownerToken }`.
- `POST /crews/join` returns `{ memberId, crewId, token, colour }`. `409` if the device is already in the crew, `403` if the crew is locked.
- Member (member token): `GET /members/me`, `PATCH /members/me` (rename), `POST /members/me/token` (rotate), `DELETE /members/me` (leave and delete own points).
- Crew owner (owner token): `PATCH /crews/:crewId` (lock or unlock), `POST /crews/:crewId/join-code` (rotate), `GET /crews/:crewId/members`, `DELETE /crews/:crewId/members/:memberId`.
- `GET /resorts/nearby?lat=…&lon=…` returns ski areas near the position, nearest first.
- `GET /resorts/:id/pistes` returns the ski area's runs and lifts as GeoJSON (cacheable, with an ETag).
- `GET /health` returns `{ ok: true, db: "up" }`.

The app detects the ski area from the phone's location and caches its pistes while online, so the map works offline.

---

## WebSocket protocol

`docs/protocol.md` is the source of truth for every message, limit, error code and close code. Swift `Codable` types and TypeScript types must match it exactly. Summary:

- Endpoint `wss://<host>/ws`. JSON messages with a `type` field.
- Phone to server: `hello` (member token), `points` (batches of up to 200).
- Server to phone: `welcome` (with `lastStoredSeq`), `snapshot`, `ack`, `update` (with `late`), `activity`, `member_joined`, `member_left`, `error`.
- `seq` increases by 1 per point and never resets. The server inserts with `ON CONFLICT DO NOTHING` on `(member_id, seq)` and acks the highest `seq` of each batch after commit, so resending is always safe.
- One batch in flight at a time, oldest points first.
- Heartbeat: ping every 15 s, terminate after 30 s without pong.

---

## Security

- **Credentials:** join code (6 characters, rotatable), member token, owner token. Tokens travel only in request bodies or `Authorization` headers, never in URLs, and are stored only as SHA-256 hashes.
- **Join protection:** `POST /crews` and `POST /crews/join` are rate-limited per IP with `@nestjs/throttler`. The owner can lock the crew, rotate the join code and remove members. New members are announced to the crew with `member_joined`.
- **One member per device per crew:** a second join from the same `deviceId` gets `409`; there is no rejoin path that could take over a member.
- **WebSocket limits:** `hello` within 10 s, 256 KB frames, 20 messages per second per connection, 20 connections per IP.
- **Authorisation:** after `hello`, a connection is bound to one member and one crew. No client message carries a member or crew ID. Crew data is only sent to connections in that crew.
- **Logs:** tokens and `Authorization` headers are redacted by pino. Positions (lat/lon, including `/resorts/nearby` queries) are never logged. Docker log rotation on the server.
- **Phone:** credentials and the `seq` counter in the Keychain with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. SwiftData store with `completeUntilFirstUserAuthentication` file protection. App Transport Security on; plain HTTP to `localhost` only in Debug builds.
- **Server:** container runs as a non-root user. No CORS (no web frontend). In production, Postgres has no published port and uses a generated password, Caddy terminates TLS with HSTS.
- **VPS:** `ufw` allowing only 22, 80 and 443, SSH keys only, `unattended-upgrades`, backups encrypted with `age` before leaving the host.
- **Repository:** Dependabot alerts and secret scanning with push protection enabled.

---

## Behaviour rules

### Recording (phone)
- Save every point to the SwiftData queue **before** trying to send it.
- While moving faster than 1 m/s: record roughly every 2 seconds. While stationary: roughly every 30 seconds. Drop points with horizontal accuracy worse than 50 m.
- Reconnect with exponential backoff (1 s, 2 s, 4 s, up to 30 s), and retry immediately when `NWPathMonitor` reports the network is back.
- Show on the main screen: recording on/off, "points waiting to send", "last sent", connection state.

### Crew map (phone)
- Apply incoming updates in batches a few times per second, not one message at a time.
- Animate each crew marker from its previous position to the new one over the time between updates.
- Trails: last 30 minutes per member. Don't draw a line across a gap longer than 60 seconds. Fill the gap when late points arrive.
- Staleness: no update for 30 seconds, grey the marker and show "last seen X min ago".
- Runs coloured by difficulty (green easy, blue intermediate, red or black advanced, following the resort's convention), lifts as thin dark lines.
- Bottom sheet listing members: name, colour, speed, current lift or run, staleness. Tapping a member flies the camera to them.

### Lift or run detection (server, Milestone 4)
- On a lift: within about 30 m of a lift line, and altitude rising steadily over the last 60 seconds.
- On a run: descending, and within about 30 m of a run.
- Otherwise: no activity label.
- Runs on the server so everyone sees the same label. Send `activity` only when the label changes.
- Unit-tested with recorded tracks.

---

## Milestones

Each milestone ends with its "Done when" check passing.

### Milestone 1: server, Docker and piste data
- `docs/protocol.md` written first.
- `docker-compose.yml` with `db` and `server`.
- NestJS app with the data model, REST API (including member and owner endpoints) and WebSocket protocol above.
- Security measures from the Security section that apply to the server: rate limits, WebSocket limits, log redaction, non-root container.
- Piste import in `tools/pistes/` and the `/resorts` endpoints.
- GPX replay client in `tools/replay/`: connects as a fake member, sends a GPX track at real speed (or faster with a flag), and randomly drops the connection for 10 to 90 seconds.
- Jest tests for idempotent inserts, message validation, the 409 join rule and crew isolation (one crew never receives another's data).
- **Done when:** the replay client disconnects for a minute, reconnects, resends overlapping points, and the database has each point exactly once, in order.

### Milestone 2: recording that never loses points
- Xcode project in `ios/`, SwiftUI, iOS 17, running on a real iPhone as a development build.
- Create or join screen (crew code + name), credentials in the Keychain, owner controls (lock, rotate code, remove member), leave crew.
- `LocationRecorder`, `PointQueue` (SwiftData), `CrewSocket` (`URLSessionWebSocketTask`) following the rules above.
- Recording screen with the status fields listed above.
- **Done when:** a 10-minute walk in airplane mode with the screen locked, followed by switching airplane mode off, ends with every point on the server, in order. Battery use over a 2-hour session is measured and recorded in `docs/decisions.md`.

### Milestone 3: live crew map
- Map screen with 3D elevation, cached pistes, crew markers, trails, staleness and bottom sheet, following the rules above.
- Performance check: SwiftUI `Map` vs `MKMapView` with real piste data and 10 animated markers. Pick one and log why.
- **Done when:** two iPhones both record and see each other moving smoothly, and putting one in airplane mode makes it go grey on the other, then its trail fills in after reconnecting.

### Milestone 4: production-ready
- Lift or run detection on the server with tests.
- `docker-compose.prod.yml` + Caddy on a VPS, hardened as described in Security. Deploy steps in `docs/deploy.md`.
- Nightly encrypted database backup.
- Daily job deleting points older than 90 days.
- TestFlight build.
- Document what MapKit shows offline after browsing a resort. Piste lines and trails always render from local data.
- Field dry run with two phones, toggling airplane mode.
- **Done when:** two real phones on the deployed server survive the dry run with complete trails, and lift or run labels are correct on a test track.

### Later
- Synced replay of everyone's day on the 3D map: shared timeline, 1x to 60x speed, follow-one-skier camera.
- Replay rooms over WebSockets: one person controls play, pause and seek; everyone in the room stays in sync.
- Day stats per member: runs, lifts, top speed, vertical metres.
- Meeting point: pick a spot, see each member's estimated arrival.

---

## Privacy and data

- Location history is personal data. Crews are private: only members with a valid token can connect.
- No analytics or third-party SDKs in the app.
- Points older than 90 days are deleted automatically. Any exported dataset is anonymised (names replaced).
- A member can leave a crew, which deletes their own points. A crew owner can remove a member, with the same effect.

---

## Quality bar

- TypeScript in strict mode. No `any` without a comment explaining why.
- Swift: no force unwraps (`!`) outside tests and previews.
- Every WebSocket message validated on the server.
- Errors are logged with enough context to debug from logs alone (member id, crew id, seq range).
- README at the root: what it is, how to run the server locally, how to run the app, how to run the replay client.
