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
- **Secrets:** member token stored in the Keychain.
- **Map:** MapKit. Start with SwiftUI `Map` using `.mapStyle(.imagery(elevation: .realistic))` (or `.standard(elevation: .realistic)`). If drawing hundreds of piste lines or animating markers is slow, switch the map screen to `MKMapView` in a `UIViewRepresentable` (use `MKGeoJSONDecoder` for pistes). Decide early in Milestone 3 with a performance test and log the decision.
- Architecture: simple and readable. Small services (`LocationRecorder`, `PointQueue`, `CrewSocket`, `CrewStore`) owned by the app and injected into views. No heavy architecture frameworks.

### Server (`server/`)
- NestJS + TypeScript, TypeORM, **plain WebSockets** via `@nestjs/websockets` and `@nestjs/platform-ws` (not Socket.IO, so the iOS app can use Apple's built-in WebSocket client).
- Postgres with PostGIS (`postgis/postgis` Docker image). Schema changes via TypeORM migrations, never `synchronize`.
- Every incoming WebSocket message validated with **zod** (discriminated union on `type`).
- Structured JSON logs via `nestjs-pino`, one line per event.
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

- `crew`: id (uuid), name, join_code (short, unique, easy to type), created_at.
- `member`: id (uuid), crew_id, name, colour (hex), device_id, token_hash, created_at. One member per device per crew.
- `point`: member_id, seq (bigint), recorded_at (timestamptz, from the phone), received_at (timestamptz, server time), lat, lon, altitude, speed (m/s, nullable), course (degrees, nullable), h_accuracy (m), v_accuracy (m, nullable), geog (geography point). Primary key on `(member_id, seq)`. Index on `(member_id, recorded_at)`.
- `ski_area`: id (OpenSkiMap id), name, country, geog (geography), GiST index.
- `piste_feature`: id (OpenSkiMap id), ski_area_id, kind (`run` or `lift`), name, difficulty (runs only), lift_type (lifts only), geog (geography line), GiST index.

Tokens: generate a random token on join, return it once, store only a SHA-256 hash.

---

## REST API

- `POST /crews` `{ name }` returns `{ crewId, joinCode }`.
- `POST /crews/join` `{ joinCode, name, deviceId }` returns `{ memberId, crewId, token, colour }`.
- `GET /resorts/nearby?lat=…&lon=…` returns ski areas near the position, nearest first.
- `GET /resorts/:id/pistes` returns the ski area's runs and lifts as GeoJSON (cacheable, with an ETag).
- `GET /health` returns `{ ok: true, db: "up" }`.

The app detects the ski area from the phone's location and caches its pistes while online, so the map works offline.

---

## WebSocket protocol

`docs/protocol.md` is the source of truth. Swift `Codable` types and TypeScript types must match it exactly.

Endpoint: `wss://<host>/ws`. Every message is JSON with a `type` field. Times are ISO 8601 UTC strings. Positions are WGS84 degrees.

### Phone to server
```json
{ "type": "hello", "token": "…", "appVersion": "0.1.0" }
```
```json
{ "type": "points", "points": [
  { "seq": 1042, "recordedAt": "2027-01-27T09:15:02Z", "lat": 46.53, "lon": 11.93,
    "alt": 2105.4, "speed": 8.2, "course": 214.0, "hAcc": 4.8, "vAcc": 3.1 }
] }
```

### Server to phone
```json
{ "type": "welcome", "memberId": "…", "crewId": "…", "serverTime": "…", "lastStoredSeq": 1041 }
```
```json
{ "type": "ack", "upToSeq": 1042 }
```
```json
{ "type": "snapshot", "serverTime": "…", "members": [
  { "memberId": "…", "name": "Alex", "colour": "#E4572E",
    "latest": { "seq": 1042, "recordedAt": "…", "lat": 46.53, "lon": 11.93, "alt": 2105.4, "speed": 8.2, "course": 214.0 },
    "trail": [ { "recordedAt": "…", "lat": 46.53, "lon": 11.93, "alt": 2105.4 } ],
    "activity": { "kind": "run", "name": "Saslong", "difficulty": "advanced" } }
] }
```
```json
{ "type": "update", "memberId": "…", "points": [ /* same shape as trail points plus speed */ ], "late": false }
```
```json
{ "type": "activity", "memberId": "…", "activity": { "kind": "lift", "name": "Ciampinoi" } }
```
```json
{ "type": "error", "code": "bad_token", "message": "…" }
```

### Rules
- The phone numbers its points with `seq`, which increases by 1 per point and **never resets**, even across app restarts and reinstalls of the queue.
- The phone always sends its oldest unsent points first, in batches of up to 200.
- The server inserts with "on conflict do nothing" on `(member_id, seq)`, so resending is always safe. After the insert commits, it replies `ack` with the highest `seq` in the batch. The phone then deletes everything up to that `seq`.
- `welcome.lastStoredSeq` lets the phone drop anything the server already has after a reconnect.
- After storing a batch, the server sends `update` to every other connected member of the crew. If the points are more than 30 seconds old, `late` is `true`, and viewers merge them into the trail by `recordedAt` instead of moving the live marker.
- On `hello`, the server sends `welcome`, then `snapshot` (latest point plus the last 30 minutes of trail per member).
- Heartbeat: the server sends a WebSocket ping every 15 seconds and closes connections that don't answer within 30 seconds.
- Unknown or invalid messages get an `error` reply and are logged, never crash the connection.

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
- NestJS app with the data model, REST API and WebSocket protocol above.
- Piste import in `tools/pistes/` and the `/resorts` endpoints.
- GPX replay client in `tools/replay/`: connects as a fake member, sends a GPX track at real speed (or faster with a flag), and randomly drops the connection for 10 to 90 seconds.
- Jest tests for idempotent inserts and message validation.
- **Done when:** the replay client disconnects for a minute, reconnects, resends overlapping points, and the database has each point exactly once, in order.

### Milestone 2: recording that never loses points
- Xcode project in `ios/`, SwiftUI, iOS 17, running on a real iPhone as a development build.
- Join screen (crew code + name), Keychain token.
- `LocationRecorder`, `PointQueue` (SwiftData), `CrewSocket` (`URLSessionWebSocketTask`) following the rules above.
- Recording screen with the status fields listed above.
- **Done when:** a 10-minute walk in airplane mode with the screen locked, followed by switching airplane mode off, ends with every point on the server, in order. Battery use over a 2-hour session is measured and recorded in `docs/decisions.md`.

### Milestone 3: live crew map
- Map screen with 3D elevation, cached pistes, crew markers, trails, staleness and bottom sheet, following the rules above.
- Performance check: SwiftUI `Map` vs `MKMapView` with real piste data and 10 animated markers. Pick one and log why.
- **Done when:** two iPhones both record and see each other moving smoothly, and putting one in airplane mode makes it go grey on the other, then its trail fills in after reconnecting.

### Milestone 4: production-ready
- Lift or run detection on the server with tests.
- `docker-compose.prod.yml` + Caddy on a VPS. Deploy steps in `docs/deploy.md`.
- Nightly database backup.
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
- A member can leave a crew and delete their own points from the app.

---

## Quality bar

- TypeScript in strict mode. No `any` without a comment explaining why.
- Swift: no force unwraps (`!`) outside tests and previews.
- Every WebSocket message validated on the server.
- Errors are logged with enough context to debug from logs alone (member id, crew id, seq range).
- README at the root: what it is, how to run the server locally, how to run the app, how to run the replay client.
