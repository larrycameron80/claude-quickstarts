package com.quickstart.netlogger.vpn

/**
 * Turns the raw packet stream from the TUN into *flow* events worth logging, and watches
 * for port scans. Pure Kotlin and time-injectable, so it is fully unit-tested.
 *
 * The TUN hands us one packet at a time — a busy TCP connection is hundreds of packets.
 * Logging every packet would drown the on-device log, so the tracker collapses packets
 * into logical flows:
 *   - **TCP**: only a bare SYN (a new outbound connection) starts a flow.
 *   - **UDP / other**: the first packet to a given destination starts a flow; further
 *     packets within [flowTtlMs] are treated as the same flow.
 *
 * Each new flow is also fed to a [ScanDetector], which flags an app that fans out to many
 * distinct destination ports in a short window — the classic port-scan signature.
 */
class FlowTracker(
    private val flowTtlMs: Long = 60_000,
    val scanDetector: ScanDetector = ScanDetector(),
) {
    data class FlowKey(
        val uid: Int,
        val protocol: Int,
        val remoteIp: String,
        val remotePort: Int,
    )

    class NewFlow(
        val key: FlowKey,
        val remoteIp: String,
        val remotePort: Int,
        val protocol: Int,
        /** Non-null when this flow pushed the owning app over the scan threshold. */
        val scanAlert: ScanDetector.Alert?,
    )

    private val lastSeen = HashMap<FlowKey, Long>()
    private var lastEvict = 0L

    /**
     * Record a packet. Returns a [NewFlow] when it opens a flow that should be logged, or
     * null when it is a continuation of an already-seen flow (or a non-connection-opening
     * TCP packet such as data or an ACK).
     */
    fun observe(uid: Int, parsed: Packet.Parsed, now: Long): NewFlow? {
        // For TCP only the SYN that opens a connection is a loggable flow start.
        if (parsed.isTcp && !parsed.isTcpSyn) return null

        val remoteIp = Packet.ipString(parsed.destIp)
        val key = FlowKey(uid, parsed.protocol, remoteIp, parsed.destPort)
        val previous = lastSeen.put(key, now)
        if (previous != null && now - previous < flowTtlMs) return null // same flow, deduped

        evictExpired(now)
        val alert = scanDetector.record(uid, parsed.destPort, now)
        return NewFlow(key, remoteIp, parsed.destPort, parsed.protocol, alert)
    }

    private fun evictExpired(now: Long) {
        if (now - lastEvict < flowTtlMs) return
        lastEvict = now
        val it = lastSeen.iterator()
        while (it.hasNext()) {
            if (now - it.next().value >= flowTtlMs) it.remove()
        }
    }
}

/**
 * Flags a port scan: one app (uid) reaching many distinct destination ports within a
 * sliding time window. Alerts are rate-limited per app by [cooldownMs] so a single scan
 * doesn't produce a burst of duplicate warnings.
 */
class ScanDetector(
    private val windowMs: Long = 10_000,
    private val portThreshold: Int = 15,
    private val cooldownMs: Long = 30_000,
) {
    class Alert(val uid: Int, val distinctPorts: Int, val windowMs: Long)

    private val recent = HashMap<Int, ArrayDeque<Pair<Long, Int>>>()
    private val lastAlert = HashMap<Int, Long>()

    fun record(uid: Int, destPort: Int, now: Long): Alert? {
        val window = recent.getOrPut(uid) { ArrayDeque() }
        window.addLast(now to destPort)
        while (window.isNotEmpty() && now - window.first().first > windowMs) {
            window.removeFirst()
        }
        val distinctPorts = window.mapTo(HashSet()) { it.second }.size
        if (distinctPorts < portThreshold) return null

        val previousAlert = lastAlert[uid]
        if (previousAlert != null && now - previousAlert < cooldownMs) return null
        lastAlert[uid] = now
        return Alert(uid, distinctPorts, windowMs)
    }
}
