package com.quickstart.netlogger.blocklist

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

/**
 * Owns the active [Blocklist] and the user's blocking preferences. The capture engine
 * reads [current] on the hot path, so swaps are atomic via [MutableStateFlow].
 *
 * Sources:
 *  - the bundled starter list in assets/blocklists/default_trackers.txt
 *  - any number of remote hosts-list URLs the user adds (StevenBlack, AdGuard, ...)
 *  - user allow/deny overrides
 */
class BlocklistManager private constructor(private val appContext: Context) {

    private val prefs = appContext.getSharedPreferences("blocklist", Context.MODE_PRIVATE)

    private val _blocklist = MutableStateFlow(Blocklist.EMPTY)
    val blocklist: StateFlow<Blocklist> = _blocklist.asStateFlow()

    private val _blockingEnabled = MutableStateFlow(prefs.getBoolean(KEY_ENABLED, true))
    val blockingEnabled: StateFlow<Boolean> = _blockingEnabled.asStateFlow()

    /** Fast read used by the DNS layer. */
    fun current(): Blocklist = _blocklist.value

    fun isBlockingEnabled(): Boolean = _blockingEnabled.value

    fun setBlockingEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_ENABLED, enabled).apply()
        _blockingEnabled.value = enabled
    }

    var sources: List<String>
        get() = prefs.getStringSet(KEY_SOURCES, emptySet())!!.toList().sorted()
        private set(value) = prefs.edit().putStringSet(KEY_SOURCES, value.toSet()).apply()

    private var customBlocked: MutableSet<String>
        get() = prefs.getStringSet(KEY_CUSTOM_BLOCK, emptySet())!!.toMutableSet()
        set(value) = prefs.edit().putStringSet(KEY_CUSTOM_BLOCK, value).apply()

    private var allowlist: MutableSet<String>
        get() = prefs.getStringSet(KEY_ALLOW, emptySet())!!.toMutableSet()
        set(value) = prefs.edit().putStringSet(KEY_ALLOW, value).apply()

    fun addSource(url: String) {
        sources = (sources + url.trim()).distinct()
    }

    fun removeSource(url: String) {
        sources = sources.filterNot { it == url }
    }

    fun blockDomain(domain: String) {
        customBlocked = customBlocked.apply { add(domain.trim().lowercase()) }
    }

    fun allowDomain(domain: String) {
        allowlist = allowlist.apply { add(domain.trim().lowercase()) }
    }

    /**
     * Rebuild the active set from all sources. Remote fetches are best-effort; a source
     * that fails to download is skipped (previous cached copy, if any, is reused).
     */
    suspend fun refresh(): RefreshResult = withContext(Dispatchers.IO) {
        val domains = HashSet<String>()

        // 1. Bundled starter list.
        runCatching {
            appContext.assets.open("blocklists/default_trackers.txt").use {
                domains += Blocklist.parse(it.readBytes().decodeToString())
            }
        }

        // 2. Cached + freshly fetched remote lists.
        var fetched = 0
        var failed = 0
        for (url in sources) {
            val text = fetchWithCache(url)
            if (text != null) {
                domains += Blocklist.parse(text)
                fetched++
            } else {
                failed++
            }
        }

        // 3. User overrides.
        domains += customBlocked
        domains -= allowlist

        _blocklist.value = Blocklist(domains)
        RefreshResult(totalDomains = domains.size, sourcesFetched = fetched, sourcesFailed = failed)
    }

    private fun fetchWithCache(url: String): String? {
        val cacheFile = appContext.cacheDir.resolve("blocklist_" + url.hashCode() + ".txt")
        val downloaded = runCatching {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15_000
                readTimeout = 30_000
                requestMethod = "GET"
            }
            conn.inputStream.use { it.readBytes().decodeToString() }
        }.getOrNull()

        if (downloaded != null) {
            runCatching { cacheFile.writeText(downloaded) }
            return downloaded
        }
        return runCatching { if (cacheFile.exists()) cacheFile.readText() else null }.getOrNull()
    }

    data class RefreshResult(val totalDomains: Int, val sourcesFetched: Int, val sourcesFailed: Int)

    companion object {
        private const val KEY_ENABLED = "enabled"
        private const val KEY_SOURCES = "sources"
        private const val KEY_CUSTOM_BLOCK = "custom_block"
        private const val KEY_ALLOW = "allow"

        @Volatile
        private var instance: BlocklistManager? = null

        fun get(context: Context): BlocklistManager =
            instance ?: synchronized(this) {
                instance ?: BlocklistManager(context.applicationContext).also { instance = it }
            }
    }
}
