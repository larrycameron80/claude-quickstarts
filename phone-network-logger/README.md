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
| **Detect the *moment* another app turns on the mic/camera** | ❌ Not possible without root | Live cross-app sensor monitoring needs the privileged `WATCH_APPOPS` permission, which Play does not grant to normal apps. Use Android 12+'s status-bar privacy indicators and the system Privacy Dashboard (there's a shortcut button in-app). |
| **Full packet/byte capture, non-DNS flows, port-scan detection** | ❌ Not in this build | Requires a userspace TCP/IP forwarder on top of the TUN. See [Extending to full L3 capture](#extending-to-full-l3-capture). |

**Bottom line:** you get a genuine, per-app, domain-level activity log and reliable
tracker blocking that keeps your internet fully working — plus an honest privacy
inventory. You do **not** get a root-level surveillance tool, because Android is
deliberately built to prevent one app from spying on another.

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

Only the virtual DNS server IP is routed into the TUN, so **non-DNS traffic bypasses the
app entirely** and your connection is never bottlenecked or broken.

### Key source files

| File | Role |
|---|---|
| `vpn/NetLoggerVpnService.kt` | The capture engine: TUN setup, read loop, block/forward, logging. |
| `vpn/Ip.kt` | IPv4/UDP parse + build + checksums (unit-tested). |
| `vpn/Dns.kt` | DNS question parsing, `NXDOMAIN` synthesis, A-record extraction (unit-tested). |
| `blocklist/Blocklist.kt` / `BlocklistManager.kt` | Hosts-list parsing, subdomain matching, remote source fetch + cache. |
| `settings/SettingsManager.kt` | Upstream resolver config (UDP / DoH) and per-app block/bypass rules. |
| `privacy/PermissionScanner.kt` | Static per-app sensitive-permission inventory. |
| `data/` | Room entity, DAO, database, UID→app resolver, CSV `LogExporter`. |
| `ui/` + `MainActivity.kt` | Jetpack Compose UI: Dashboard, Traffic, Trackers, Privacy, Settings. |

---

## Build & run

Requires **Android Studio** (Koala or newer) with an Android SDK. The engine needs a
**physical device or an emulator image running Android 10 (API 29)+** for per-app
attribution; `minSdk` is 26.

```bash
# From this directory, with the Android SDK installed and ANDROID_HOME set:
./gradlew assembleDebug          # build the APK
./gradlew installDebug           # install onto a connected device/emulator
./gradlew testDebugUnitTest      # run the JVM unit tests (Ip / Dns / Blocklist)
```

Or just open `phone-network-logger/` in Android Studio and press Run.

Then, in the app:

1. **Dashboard → Start capture.** Android shows a VPN consent dialog — approve it. A
   persistent notification indicates capture is active.
2. Browse your phone. The **Traffic** tab fills with per-app DNS activity in real time.
3. **Trackers** tab: toggle blocking, add community blocklist URLs, see the most-blocked
   domains.
4. **Privacy** tab: review which apps can reach the mic, camera, location, etc.

> The app declares `QUERY_ALL_PACKAGES` so the Privacy tab can enumerate installed apps —
> that inventory is the whole point. If you ever publish this, be ready to justify it to
> Play review or replace it with a scoped `<queries>` element.

---

## Extending to full L3 capture

To log **all** connections (not just DNS) — bytes, non-DNS UDP/TCP, port scans — route
`0.0.0.0/0` into the TUN and add a userspace forwarder that terminates each flow on a
`protect()`-ed socket and relays it (a "tun2socks"). The event schema (`ConnectionEvent`)
and UI already carry protocol/remote-address fields for this. This is a large addition
(a correct TCP state machine) and is intentionally left out of the scaffold; the common
approach is to bundle a native `tun2socks` via NDK.

---

## Legal & ethical use

Use this **only on devices you own or are authorized to manage**. It is a personal
privacy and defensive-security tool. It inspects DNS metadata locally and never exfiltrates
your traffic. Do not use it to surveil other people.
