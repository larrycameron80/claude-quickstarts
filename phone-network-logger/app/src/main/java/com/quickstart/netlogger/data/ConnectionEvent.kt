package com.quickstart.netlogger.data

import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * A single observed network event. Today these are produced by the DNS layer of the
 * capture engine (every domain any app tries to resolve, plus whether we blocked it).
 * The schema intentionally has room for L3/L4 flow events too, so the same log and UI
 * can carry richer capture if the native forwarding engine is added later.
 */
@Entity(tableName = "events")
data class ConnectionEvent(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val timestamp: Long,
    /** DNS_QUERY, DNS_BLOCKED, DNS_ALLOWED — see [EventKind]. */
    val kind: String,
    val domain: String?,
    /** Linux UID that owned the socket, or -1 if attribution failed. */
    val uid: Int,
    val packageName: String?,
    val appLabel: String?,
    /** For allowed lookups, the first resolved IP (best effort). */
    val remoteAddress: String?,
    val protocol: String,
    val blocked: Boolean,
    /** TRACKER when the domain matched the blocklist, otherwise NORMAL. */
    val category: String,
)

object EventKind {
    const val DNS_QUERY = "DNS_QUERY"
    const val DNS_BLOCKED = "DNS_BLOCKED"
    const val DNS_ALLOWED = "DNS_ALLOWED"
}

object EventCategory {
    const val TRACKER = "TRACKER"
    const val NORMAL = "NORMAL"

    /** Blocked because the user set a full-block rule on the owning app. */
    const val APP_BLOCKED = "APP_BLOCKED"
}
