package com.quickstart.netlogger.data

import android.content.Context
import android.content.pm.PackageManager
import java.util.concurrent.ConcurrentHashMap

data class AppIdentity(val packageName: String?, val label: String?)

/**
 * Maps a socket-owning Linux UID to a human-readable app. Results are cached because
 * the capture engine resolves this on every DNS packet and PackageManager lookups are
 * comparatively expensive.
 */
class AppInfoResolver(context: Context) {
    private val pm: PackageManager = context.applicationContext.packageManager
    private val cache = ConcurrentHashMap<Int, AppIdentity>()

    fun resolve(uid: Int): AppIdentity {
        if (uid < 0) return UNKNOWN
        cache[uid]?.let { return it }

        val identity = runCatching {
            val packages = pm.getPackagesForUid(uid)
            val primary = packages?.firstOrNull()
            if (primary == null) {
                AppIdentity(null, "uid $uid")
            } else {
                val label = runCatching {
                    pm.getApplicationLabel(pm.getApplicationInfo(primary, 0)).toString()
                }.getOrNull()
                AppIdentity(primary, label ?: primary)
            }
        }.getOrDefault(UNKNOWN)

        cache[uid] = identity
        return identity
    }

    companion object {
        private val UNKNOWN = AppIdentity(null, "unknown")
    }
}
