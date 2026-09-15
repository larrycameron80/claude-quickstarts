package com.quickstart.netlogger.data

import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * A single observed network event. These come from two engines:
 *  - the **DNS layer** (every domain any app resolves, plus whether it was blocked), and
 *  - the **full-capture layer** (every TCP/UDP connection an app opens, plus port-scan
 *    alerts), when full-capture mode is enabled.
 * The one schema and UI carry both.
 */
@Entity(tableName = "events")
data class ConnectionEvent(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val timestamp: Long,
    /** See [EventKind]: DNS_* for lookups, TCP_CONNECT / UDP_FLOW for connections, PORT_SCAN. */
    val kind: String,
    /** Domain for DNS events; null for raw connection/scan events. */
    val domain: String?,
    /** Linux UID that owned the socket, or -1 if attribution failed. */
    val uid: Int,
    val packageName: String?,
    val appLabel: String?,
    /** Resolved IP (DNS) or the remote endpoint IP (connections). */
    val remoteAddress: String?,
    /** Remote port for connection events; 0 for DNS/scan events. */
    val remotePort: Int = 0,
    val protocol: String,
    val blocked: Boolean,
    /** See [EventCategory]. */
    val category: String,
)

object EventKind {
    const val DNS_QUERY = "DNS_QUERY"
    const val DNS_BLOCKED = "DNS_BLOCKED"
    const val DNS_ALLOWED = "DNS_ALLOWED"

    /** Full-capture: an app opened a TCP connection (SYN observed). */
    const val TCP_CONNECT = "TCP_CONNECT"

    /** Full-capture: an app started a UDP flow to a destination. */
    const val UDP_FLOW = "UDP_FLOW"

    /** Full-capture: an app reached many distinct ports in a short window. */
    const val PORT_SCAN = "PORT_SCAN"
}

object EventCategory {
    const val TRACKER = "TRACKER"
    const val NORMAL = "NORMAL"

    /** Blocked because the user set a full-block rule on the owning app. */
    const val APP_BLOCKED = "APP_BLOCKED"

    /** A raw connection observed by the full-capture engine. */
    const val CONNECTION = "CONNECTION"

    /** A port-scan alert raised by the scan detector. */
    const val SCAN = "SCAN"
}
