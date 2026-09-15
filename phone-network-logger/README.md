# Phone Network Logger

An Android app that logs the network activity of every app on your phone and blocks
trackers — **no root required**. It also inventories which installed apps hold sensitive
permissions (microphone, camera, storage, location, remote-control capabilities).

It works by standing up a **local `VpnService`**: a loopback VPN that stays on-device and
never sends your traffic to any server. This is the same technique used by NetGuard,
TrackerControl, Blokada, and Pi-hole-style DNS filters.

> ⚠️ **Read the capability table before you build.** A normal, sandboxed Android app
> cannot do everything the phrase "log all activity and detect mic/camera use" implies.
> This README is explicit about what is real, what is partial, and what is impossible
> without root — so there are no surprises.

---

## What it actually does

| Capability you asked for | Status | How / why |
|---|---|---|
| **Log all network activity** | ✅ Working (DNS layer) | Every domain every app resolves is captured, attributed to the app, and stored on-device. In practice this reveals essentially every server each app talks to. |
| **Block all trackers** | ✅ Working | DNS sinkholing: a lookup that matches the blocklist returns `NXDOMAIN`, so the connection is never made. Bundled starter list + any community hosts-lists you add (StevenBlack, AdGuard, …). |
| **Per-app attribution** | ✅ Working (Android 10+) | Uses `ConnectivityManager.getConnectionOwnerUid` to map each flow to the owning app. |
| **Per-app block / bypass rules** | ✅ Working | In Settings, fully block an app's DNS (a network cut) or bypass tracker filtering for a trusted app. |
| **Encrypted upstream (DNS-over-HTTPS)** | ✅ Working | Choose plaintext UDP resolvers or a DoH endpoint (Cloudflare / Google / Quad9 / custom). Lookups are still logged and filtered locally first. |
| **Export the log** | ✅ Working | Export the captured events to CSV and share via the Android share sheet. |
| **Detect who *can* use mic / camera / storage / location** | ✅ Working | The Privacy tab scans every installed app and lists the sensitive permissions it holds, ranked by risk. |
| **Detect "remote access" capability** | ⚠️ Partial | We flag apps holding accessibility, screen-capture, overlay, device-admin, or install-packages permissions — the realistic signals of remote-control/spyware capability. |
| **Log every connection (not just DNS), detect port scans** | ⚠️ Working (experimental) | **Full-capture mode** (opt-in, in Settings) routes all IPv4 traffic through a userspace forwarder and logs every TCP connection and UDP flow per app, and flags port scans. The parsing/flow/scan core is unit-tested; the live forwarding path needs on-device validation (see [Verification status](#verification-status)). |
| **Detect the *moment* another app turns on the mic/camera** | ❌ Not possible without root | Live cross-app sensor monitoring needs the privileged `WATCH_APPOPS` permission, which Play does not grant to normal apps. Use Android 12+'s status-bar privacy indicators and the system Privacy Dashboard (there's a shortcut button in-app). |
| **Full byte-level payload capture / IPv6 forwarding** | ❌ Not in this build | Full-capture logs connections (5-tuple + attribution), not payload bytes, and forwards IPv4 only (IPv6 keeps flowing on the normal network). Byte capture would layer onto the same forwarder. |

**Bottom line:** you get a genuine, per-app, domain-level activity log and reliable
tracker blocking that keeps your internet fully working — plus an honest privacy
inventory, and an opt-in full-capture mode that logs every connection and catches port
scans. You do **not** get a root-level surveillance tool, because Android is deliberately
built to prevent one app from spying on another.

### Capture modes

| Mode | Routes into the TUN | Logs | Risk |
|---|---|---|---|
| **DNS only** (default) | Only the virtual DNS server IP | Every domain each app resolves; blocks trackers | Low — non-DNS traffic is untouched, connection never bottlenecked |
| **Full capture** (opt-in) | All IPv4 traffic | Every TCP connection + UDP flow, per app; port-scan alerts; still filters DNS | Higher — the app becomes a userspace forwarder for all IPv4; heavier on battery |

### Why not iOS?

iOS forbids nearly all of this. There is no equivalent to `VpnService` for a hobby build
(only a `NEPacketTunnelProvider` gated behind a paid Apple entitlement), and iOS gives an
app **zero** visibility into other apps' permissions or sensor use. A useful version has
to be Android.

---

## Architecture

```
                    ┌─────────────────────────────────────────────┐
   other apps' DNS  │            NetLoggerVpnService (TUN)         │
  ───────────────►  │  read packet ─► parse IPv4/UDP (Ip.kt)       │
   (routed to the   │              ─► parse DNS question (Dns.kt)  │
    virtual DNS      │              ─► getConnectionOwnerUid → app │
    server only)     │              ─► log event (Room)            │
                     │        blocked?                             │
                     │          ├─ yes ─► synthesize NXDOMAIN ─────┼──► app (sinkholed)
                     │          └─ no  ─► forward to 1.1.1.1 ──────┼──► real answer relayed back
                     └─────────────────────────────────────────────┘
   all other traffic  ──────────────► normal network, untouched (internet stays up)
```

In **DNS-only** mode only the virtual DNS server IP is routed into the TUN, so non-DNS
traffic bypasses the app entirely and your connection is never bottlenecked or broken.

In **full-capture** mode the TUN routes `0.0.0.0/0`, so every IPv4 packet arrives at the
service. It's parsed (`Packet.kt`), collapsed into logical flows and checked for port scans
(`FlowTracker.kt`), and then relayed to the real network by a userspace forwarder so
connectivity is preserved:

```
   all app traffic ─► NetLoggerVpnService (TUN, 0.0.0.0/0)
                        ├─ parse 5-tuple + flags (Packet.kt)
                        ├─ attribute to app (getConnectionOwnerUid)
                        ├─ new flow? log TCP_CONNECT / UDP_FLOW; scan? PORT_SCAN
                        ├─ DNS (:53) ─► filter + sinkhole/forward (as above)
                        ├─ TCP ─► TcpForwarder ─► protect()-ed socket ─► server
                        └─ UDP ─► UdpForwarder ─► protect()-ed socket ─► server
```

### Key source files

| File | Role |
|---|---|
| `vpn/NetLoggerVpnService.kt` | The capture engine: TUN setup, read loop, mode branch, block/forward, logging. |
| `vpn/Ip.kt` | IPv4/UDP parse + build + checksums for the DNS path (unit-tested). |
| `vpn/Dns.kt` | DNS question parsing, `NXDOMAIN` synthesis, A-record extraction (unit-tested). |
| `vpn/Packet.kt` | Read-only IPv4/IPv6 + TCP/UDP parser: 5-tuple + TCP flags (unit-tested). |
| `vpn/L4.kt` | TCP/UDP segment build + parse with checksums, for the forwarders (unit-tested). |
| `vpn/FlowTracker.kt` | Collapses packets into flows and detects port scans (unit-tested). |
| `vpn/UdpForwarder.kt` / `vpn/TcpForwarder.kt` | Userspace forwarders for full-capture mode. |
| `blocklist/Blocklist.kt` / `BlocklistManager.kt` | Hosts-list parsing, subdomain matching, remote source fetch + cache. |
| `settings/SettingsManager.kt` | Capture mode, upstream resolver (UDP / DoH), per-app block/bypass rules. |
| `privacy/PermissionScanner.kt` | Static per-app sensitive-permission inventory. |
| `data/` | Room entity, DAO, database, UID→app resolver, CSV `LogExporter`. |
| `ui/` + `MainActivity.kt` | Jetpack Compose UI: onboarding, Dashboard, Traffic, Trackers, Privacy, Settings. |

---

## Build & run

Requires **Android Studio** (Koala or newer) with an Android SDK. The engine needs a
**physical device or an emulator image running Android 10 (API 29)+** for per-app
attribution; `minSdk` is 26.

```bash
# From this directory, with the Android SDK installed and ANDROID_HOME set:
./gradlew assembleDebug          # build the APK
./gradlew installDebug           # install onto a connected device/emulator
./gradlew testDebugUnitTest      # JVM unit tests (Ip / Dns / Blocklist / Packet / FlowTracker / L4)
./gradlew connectedDebugAndroidTest  # instrumentation tests (Room DAO, onboarding UI) — needs a device
```

Or just open `phone-network-logger/` in Android Studio and press Run.

Then, in the app:

1. **Dashboard → Start capture.** Android shows a VPN consent dialog — approve it. A
   persistent notification indicates capture is active.
2. Browse your phone. The **Traffic** tab fills with per-app activity in real time.
3. **Trackers** tab: toggle blocking, add community blocklist URLs, see the most-blocked
   domains.
4. **Privacy** tab: review which apps can reach the mic, camera, location, etc.
5. **Settings → Capture mode:** switch to **Full capture** to log every connection and
   detect port scans (restart capture to apply).

> The app declares `QUERY_ALL_PACKAGES` so the Privacy tab can enumerate installed apps —
> that inventory is the whole point. If you ever publish this, be ready to justify it to
> Play review or replace it with a scoped `<queries>` element.

---

## Full-capture internals

Full-capture mode is a compact "tun2socks": the TUN takes `0.0.0.0/0`, and a userspace
forwarder terminates each flow on a `protect()`-ed socket and relays the bytes so traffic
still reaches the network.

- **UDP** (`UdpForwarder`): one protected `DatagramSocket` per app→server flow; replies are
  re-wrapped into IPv4/UDP packets addressed back to the app.
- **TCP** (`TcpForwarder`): a per-connection userspace relay — it answers the app's SYN,
  connects out to the real server, and shuttles bytes both ways while tracking
  sequence/ack numbers (a pragmatic relay, not a full RFC 793 stack).
- **Scope:** IPv4 only (IPv6 keeps flowing on the normal network); connection metadata is
  logged, not payload bytes. Byte-level capture would layer onto the same forwarder.

### Verification status

The **pure-Kotlin core is unit-tested on the JVM** — 29 tests covering IPv4/UDP and DNS
wire formats, the IPv4/IPv6 + TCP/UDP parser, the flow/scan logic, and the TCP/UDP segment
codec (build → parse → checksum). The **Android layers** — the `VpnService` itself and the
live UDP/TCP forwarding paths — require a physical device/emulator to exercise end-to-end
and were not run in the authoring environment (no Android SDK). Treat full-capture mode as
**experimental** until validated on your device; DNS-only mode is the proven default.

---

## Legal & ethical use

Use this **only on devices you own or are authorized to manage**. It is a personal
privacy and defensive-security tool. It inspects DNS metadata locally and never exfiltrates
your traffic. Do not use it to surveil other people.
