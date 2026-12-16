# Protocol

Source of truth for the contract between the iOS app and the server. The Swift `Codable` types, the server's zod schemas and the replay client must match this document exactly. Change this file first, then the code.

## Conventions

- All bodies and messages are JSON, UTF-8, with `camelCase` keys.
- Times are ISO 8601 UTC strings with a `Z` suffix, for example `2027-01-27T09:15:02Z`. Fractional seconds are allowed (`2027-01-27T09:15:02.250Z`).
- Positions are WGS84 degrees. Altitude is metres above sea level. Speed is m/s. Course is degrees clockwise from true north, `0` to `360`.
- IDs are UUID strings, except ski area and piste IDs, which are OpenSkiMap IDs (opaque strings).
- `seq` is a positive integer. It fits in a JSON number (below 2^53) and is stored as `bigint`.
- Optional fields are present with value `null` rather than omitted.
- Tokens are 43-character base64url strings (32 random bytes). The server stores only their SHA-256 hash.

---

## Credentials

| Credential | Issued by | Grants | Sent as |
|---|---|---|---|
| Join code | `POST /crews`, `POST /crews/:crewId/join-code` | joining the crew while it is unlocked | request body |
| Member token | `POST /crews/join`, `POST /members/me/token` | the WebSocket and `/members/me` endpoints | `hello.token`, or `Authorization: Bearer <token>` |
| Owner token | `POST /crews` | crew management endpoints | `Authorization: Bearer <token>` |

- Tokens are never sent in URLs, so they never appear in access or proxy logs.
- The app keeps its member token, owner token (if any), `deviceId` and `seq` counter in the Keychain.

---

## REST API

Base URL: `https://<host>`. Errors use the standard NestJS shape:

```json
{ "statusCode": 400, "message": "…", "error": "Bad Request" }
```

Common errors on every endpoint: `400` invalid body or query, `401` missing or invalid token, `429` rate limited.

### Rate limits

Per client IP (behind the reverse proxy, the IP comes from `X-Forwarded-For`):

| Endpoint | Limit |
|---|---|
| `POST /crews` | 5 per minute |
| `POST /crews/join` | 10 per minute |
| everything else | 60 per minute |

A limited request gets `429` with a `Retry-After` header.

### `POST /crews`

Creates a crew.

Request:
```json
{ "name": "Weekend crew" }
```
- `name`: 1 to 60 characters after trimming.

Response `201`:
```json
{ "crewId": "6f1c…", "joinCode": "K7XM2P", "ownerToken": "…" }
```
- `joinCode`: 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no `0`, `O`, `1`, `I`, `L`). Matching is case-insensitive.
- `ownerToken`: returned only here. The creator still joins as a member with `POST /crews/join`.

### `POST /crews/join`

Joins a crew.

Request:
```json
{ "joinCode": "k7xm2p", "name": "Alex", "deviceId": "3b9e…" }
```
- `name`: 1 to 40 characters after trimming.
- `deviceId`: a UUID the app generates once and keeps in the Keychain.

Response `201`:
```json
{ "memberId": "a41d…", "crewId": "6f1c…", "token": "…", "colour": "#E4572E" }
```
- `token`: returned only here.
- `colour`: assigned from a fixed palette, so members of a crew get distinct colours.
- Other connected members receive `member_joined`.

Errors:
- `404` unknown join code.
- `403` with `message: "crew_locked"` when the crew is locked.
- `409` when this `deviceId` is already a member of the crew. The app should reuse the token in its Keychain instead of joining again.

### `GET /members/me`

Auth: member token.

Response `200`:
```json
{ "memberId": "a41d…", "crewId": "6f1c…", "name": "Alex", "colour": "#E4572E" }
```

### `PATCH /members/me`

Auth: member token. Renames the member.

Request:
```json
{ "name": "Alex B" }
```
Response `200`: same body as `GET /members/me`.

### `POST /members/me/token`

Auth: member token. Replaces the member token, for example if the old one may have leaked.

Response `200`:
```json
{ "token": "…" }
```
- The old token stops working immediately.
- Every open WebSocket of this member is closed with `4409`. The app reconnects with the new token.

### `DELETE /members/me`

Auth: member token. Leaves the crew.

Response `204`.
- Deletes the member, their token and all their points.
- Their open WebSockets are closed with `4403`. Other members receive `member_left`.

### `PATCH /crews/:crewId`

Auth: owner token for this crew. Locks or unlocks joining.

Request:
```json
{ "locked": true }
```
Response `200`:
```json
{ "crewId": "6f1c…", "name": "Weekend crew", "locked": true }
```

### `POST /crews/:crewId/join-code`

Auth: owner token for this crew. Replaces the join code. The old code stops working immediately.

Response `200`:
```json
{ "joinCode": "Q4TZ9H" }
```

### `GET /crews/:crewId/members`

Auth: owner token for this crew.

Response `200`:
```json
{ "members": [
  { "memberId": "a41d…", "name": "Alex", "colour": "#E4572E", "createdAt": "2027-01-26T18:02:11Z" }
] }
```

### `DELETE /crews/:crewId/members/:memberId`

Auth: owner token for this crew. Removes a member.

Response `204`.
- Same effect as the member leaving: member, token and points are deleted, their sockets are closed with `4403`, and other members receive `member_left`.

Errors: `404` unknown member.

### `GET /resorts/nearby?lat=…&lon=…&radiusM=…`

No auth. Ski areas near a position, nearest first. Used by the app to detect where it is.

- `lat`, `lon`: required.
- `radiusM`: optional, default `10000`, maximum `50000`.
- The server does not log the position.

Response `200`:
```json
{ "skiAreas": [
  { "id": "a1b2…", "name": "Val Gardena", "country": "IT", "distanceM": 820 }
] }
```
- `distanceM`: metres from the position to the ski area's geometry, `0` if inside it.
- Empty list if nothing is in range. Only the Alps are imported (lat 43.5 to 48.5, lon 5.0 to 16.5).

### `GET /resorts/:id/pistes`

No auth. Runs and lifts for one ski area, as a GeoJSON `FeatureCollection`.

```json
{ "type": "FeatureCollection", "features": [
  { "type": "Feature", "id": "r123",
    "geometry": { "type": "LineString", "coordinates": [[11.93, 46.53], [11.94, 46.52]] },
    "properties": { "kind": "run", "name": "Saslong", "difficulty": "advanced", "liftType": null } },
  { "type": "Feature", "id": "l456",
    "geometry": { "type": "LineString", "coordinates": [[11.75, 46.55], [11.76, 46.56]] },
    "properties": { "kind": "lift", "name": "Ciampinoi", "difficulty": null, "liftType": "gondola" } }
] }
```
- Coordinates are `[lon, lat]`, as GeoJSON requires.
- `geometry` is `LineString` or `MultiLineString`. Area-shaped runs are not included.
- `kind`: `run` or `lift`.
- `difficulty` (runs): `novice`, `easy`, `intermediate`, `advanced`, `expert`, `freeride`, `extreme` or `null`. The app maps these to the local colour convention.
- `liftType` (lifts): OpenSkiMap's lift type, for example `chair_lift`, `gondola`, `cable_car`, `drag_lift`, or `null`.
- Headers: `ETag` and `Cache-Control: public, max-age=3600`. A request with a matching `If-None-Match` gets `304` with no body. The ETag only changes when the pistes are re-imported.

Errors: `404` unknown ski area.

### `GET /health`

No auth. Response `200`:
```json
{ "ok": true, "db": "up" }
```
Response `503` when the database is unreachable:
```json
{ "ok": false, "db": "down" }
```

---

## WebSocket

Endpoint: `wss://<host>/ws` (`ws://localhost:3000/ws` in local development). One JSON object per text frame. Every message has a `type` field.

### Limits

| Limit | Value | On breach |
|---|---|---|
| Time to send a valid `hello` after connecting | 10 s | close `4408` |
| Frame size | 256 KB | close `1009` |
| Messages per connection | 20 per second | close `4429` |
| Open connections per IP | 20 | close `4429` |
| Points per batch | 200 | `error` `invalid_message` |

### Connection lifecycle

```
phone                                   server
  | -- connect ---------------------------> |
  | -- hello {token} ---------------------> |   within 10 s
  | <------------- welcome {lastStoredSeq} -- |
  | <--------------------------- snapshot -- |
  | -- points [seq 1042..1060] -----------> |
  | <-------------------- ack {upToSeq 1060} |   (other members get `update`)
  | <------- update / activity / member_* -- |   (from other members)
  | <------------------------------- ping -- |   every 15 s
  | -- pong ------------------------------> |   automatic in URLSessionWebSocketTask
```

1. The phone sends `hello` as its first message, within 10 seconds.
2. The server replies `welcome`, then `snapshot`.
3. The phone drops queued points with `seq <= lastStoredSeq`, then sends the rest as `points` batches.
4. From then on the phone receives `ack`, `update`, `activity`, `member_joined`, `member_left` and `error` messages.

### Authorisation

- After `hello`, the connection is bound to one member and one crew. Every later message acts as that member, in that crew.
- No message from the phone carries a member or crew ID, so a phone cannot act as anyone else.
- The server only sends a crew's data to connections bound to that crew.

### Phone to server

#### `hello`

```json
{ "type": "hello", "token": "…", "appVersion": "0.1.0" }
```
- `token`: the member token.
- `appVersion`: semver string, logged for debugging.

#### `points`

```json
{ "type": "points", "points": [
  { "seq": 1042, "recordedAt": "2027-01-27T09:15:02Z", "lat": 46.53, "lon": 11.93,
    "alt": 2105.4, "speed": 8.2, "course": 214.0, "hAcc": 4.8, "vAcc": 3.1 }
] }
```

| Field | Type | Constraint |
|---|---|---|
| `seq` | integer | `>= 1` |
| `recordedAt` | time | not more than 5 minutes in the future (server clock) |
| `lat` | number | `-90` to `90` |
| `lon` | number | `-180` to `180` |
| `alt` | number | `-500` to `9000` metres |
| `speed` | number or `null` | `0` to `100` |
| `course` | number or `null` | `0` to `360` |
| `hAcc` | number | `>= 0` |
| `vAcc` | number or `null` | `>= 0` |

- Batch size: 1 to 200 points.
- Points are in strictly increasing `seq` order. Gaps in `seq` are allowed.

### Server to phone

#### `welcome`

```json
{ "type": "welcome", "memberId": "a41d…", "crewId": "6f1c…",
  "serverTime": "2027-01-27T09:15:04Z", "lastStoredSeq": 1041 }
```
- `lastStoredSeq`: the highest `seq` stored for this member, `0` if none.
- `serverTime`: lets the phone estimate clock skew.

#### `ack`

```json
{ "type": "ack", "upToSeq": 1042 }
```
- Sent after the batch's insert has committed. `upToSeq` is the highest `seq` in the batch, including points that were already stored. The phone deletes every queued point with `seq <= upToSeq`.

#### `snapshot`

```json
{ "type": "snapshot", "serverTime": "2027-01-27T09:15:04Z", "members": [
  { "memberId": "a41d…", "name": "Alex", "colour": "#E4572E",
    "latest": { "seq": 1042, "recordedAt": "2027-01-27T09:15:02Z", "lat": 46.53, "lon": 11.93,
                "alt": 2105.4, "speed": 8.2, "course": 214.0 },
    "trail": [ { "recordedAt": "2027-01-27T08:45:10Z", "lat": 46.54, "lon": 11.92, "alt": 2240.0 } ],
    "activity": { "kind": "run", "name": "Saslong", "difficulty": "advanced" } }
] }
```
- Includes every member of the crew, including the receiving member and members who are offline.
- `latest`: the member's most recent point by `recordedAt`, or `null` if they have none.
- `trail`: points from the 30 minutes before `latest.recordedAt`, oldest first. Empty if `latest` is `null`.
- `activity`: current label or `null`.

#### `update`

```json
{ "type": "update", "memberId": "a41d…", "late": false, "points": [
  { "recordedAt": "2027-01-27T09:15:02Z", "lat": 46.53, "lon": 11.93, "alt": 2105.4, "speed": 8.2 }
] }
```
- Sent to every other connected member of the crew after a batch is stored. Only newly inserted points are included; if a batch was entirely duplicates, no `update` is sent.
- Points are oldest first.
- `late` is `true` when the newest point in the batch was recorded more than 30 seconds before the server received it. Viewers merge late points into the trail by `recordedAt` and do not move the live marker. When `late` is `false`, viewers append the points and animate the marker to the last one.

#### `activity`

```json
{ "type": "activity", "memberId": "a41d…", "activity": { "kind": "lift", "name": "Ciampinoi", "difficulty": null } }
```
- Sent to every connected member of the crew, including the member themselves, only when the label changes.
- `activity` is `null` when the member is no longer on a lift or run.
- `kind`: `lift` or `run`. `name` may be `null` for unnamed features. `difficulty` is `null` for lifts.

#### `member_joined`

```json
{ "type": "member_joined", "memberId": "b72e…", "name": "Sam", "colour": "#3E8EDE" }
```
- Sent to every connected member of the crew when someone joins, so a newcomer is always visible to the crew.

#### `member_left`

```json
{ "type": "member_left", "memberId": "b72e…" }
```
- Sent when a member leaves or is removed. Viewers remove the member's marker and trail.

#### `error`

```json
{ "type": "error", "code": "invalid_message", "message": "points[3].lat: Number must be less than or equal to 90" }
```

| `code` | When | Connection |
|---|---|---|
| `bad_token` | `hello` with an unknown or replaced token | closed with `4401` |
| `not_authenticated` | any message before a successful `hello` | stays open |
| `already_authenticated` | a second `hello` | stays open |
| `invalid_json` | the frame is not valid JSON | stays open |
| `unknown_type` | `type` is missing or not recognised | stays open |
| `invalid_message` | the message fails validation | stays open |
| `internal` | an unexpected server error | stays open |

- `message` is for logs and debugging, not for display.
- A rejected `points` batch gets no `ack`, so the phone keeps the points and retries later. If the same batch keeps failing validation, the phone logs it and drops the offending points, so one bad point cannot block the queue forever.

### Heartbeat

- The server sends a WebSocket ping frame every 15 seconds.
- At each ping, a connection whose last pong is more than 30 seconds old is terminated instead, so a silent connection is dropped 30 to 45 seconds after its last pong. The phone sees an abnormal close (`1006`) and reconnects with backoff.
- `URLSessionWebSocketTask` answers pings automatically.

### Close codes

| Code | Meaning | Phone should |
|---|---|---|
| `1000` | normal close | reconnect with backoff |
| `1001` | server shutting down | reconnect with backoff |
| `1009` | frame too large | log it, reconnect with backoff |
| `4401` | bad token | stop reconnecting, clear credentials, show the join screen |
| `4403` | member left or was removed | stop reconnecting, clear credentials and queue, show the join screen |
| `4408` | no `hello` in time | reconnect with backoff |
| `4409` | token replaced | reconnect with the token now in the Keychain |
| `4429` | rate limit | reconnect with backoff, starting at 30 s |

---

## Rules

- `seq` increases by 1 per recorded point and never resets, even across app restarts and reinstalls. The phone keeps its counter in the Keychain next to the token.
- The phone saves every point to its local queue before sending it.
- The phone sends its oldest unsent points first, in batches of up to 200, and waits for `ack` before sending the next batch.
- The server inserts with `ON CONFLICT (member_id, seq) DO NOTHING`, so resending is always safe.
- After a reconnect, `welcome.lastStoredSeq` tells the phone what the server already has.
- Unknown or invalid messages get an `error` reply and are logged. They never crash or close the connection; only the limits above and `bad_token` close it.
