# Changelog

## 0.1.0

Initial scaffold of the Phone Network Logger Android app.

- Local `VpnService` capture engine that inspects DNS for every app without root.
- Per-app attribution via `getConnectionOwnerUid` (Android 10+).
- Tracker blocking by DNS sinkholing (`NXDOMAIN`) with a bundled starter blocklist and
  support for adding remote community hosts-lists.
- On-device event log (Room) with dashboard, traffic log, and tracker views.
- Privacy tab: static inventory of installed apps holding sensitive permissions
  (microphone, camera, location, storage, contacts, SMS, phone, body sensors, network,
  and remote-control/overlay capabilities), risk-ranked.
- JVM unit tests for IPv4/UDP packet build+parse+checksums, DNS parsing and `NXDOMAIN`
  synthesis, and blocklist parsing/subdomain matching.
