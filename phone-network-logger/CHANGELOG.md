# Changelog

## 0.3.0

- **Full-capture mode (experimental):** an opt-in capture mode that routes all IPv4
  traffic through the app and logs **every** TCP connection and UDP flow — not just DNS —
  with per-app attribution, relaying traffic through a userspace forwarder
  (`TcpForwarder` / `UdpForwarder`) so connectivity is preserved. DNS-only stays the
  default.
- **Port-scan detection:** the new `ScanDetector` flags an app that reaches many distinct
  destination ports in a short window; alerts appear in the traffic log.
- New pure-Kotlin, unit-tested core: `Packet` (IPv4/IPv6 + TCP/UDP parsing), `FlowTracker`
  (connection de-duplication + scan detection), and `L4` (TCP/UDP segment build+parse with
  checksums). 19 new JVM tests (29 total).
- New capture-mode selector in Settings and a first-run onboarding screen; the traffic log
  now renders connection and port-scan events alongside DNS.
- Event schema gains a `remote_port` column (Room bumped to v2) and CSV export includes it.
- Android instrumentation tests added: Room DAO aggregation and a Compose onboarding smoke
  test.

## 0.2.0

- Configurable upstream resolver: choose plaintext UDP resolvers or DNS-over-HTTPS
  (Cloudflare / Google / Quad9 / custom endpoint). Queries are still logged and filtered
  locally before forwarding.
- Per-app rules: fully block an app's DNS (network cut) or bypass tracker filtering for a
  trusted app, applied on the capture hot path.
- Log export: export the captured event log to CSV and share it via the Android share
  sheet (through a `FileProvider`).
- New Settings tab hosting the resolver and per-app rule controls.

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
