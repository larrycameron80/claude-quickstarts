package com.quickstart.netlogger.settings

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class ResolverMode { UDP, DOH }

/**
 * How much traffic the capture engine routes into the TUN.
 *
 *  - [DNS_ONLY]: the default. Only DNS is inspected; all other traffic keeps flowing over
 *    the normal network untouched. Proven, low-risk, and never bottlenecks the connection.
 *  - [FULL]: routes all IPv4 traffic through a userspace forwarder so **every** TCP/UDP
 *    connection is logged and port scans are detected. Heavier, and the userspace
 *    forwarder is the experimental part of the app (see the README).
 */
enum class CaptureMode { DNS_ONLY, FULL }

/**
 * The upstream DNS resolver the capture engine forwards allowed queries to.
 *
 *  - [ResolverMode.UDP]: classic plaintext DNS to the given IPs (fast, unencrypted).
 *  - [ResolverMode.DOH]: DNS-over-HTTPS to [dohUrl] (encrypted; hides your lookups from
 *    the network). Queries are still logged and filtered locally before they leave.
 */
data class ResolverConfig(
    val mode: ResolverMode = ResolverMode.UDP,
    val udpServers: List<String> = listOf("1.1.1.1", "8.8.8.8"),
    val dohUrl: String = "https://cloudflare-dns.com/dns-query",
)

/**
 * User settings read on the capture hot path. Like [com.quickstart.netlogger.blocklist.BlocklistManager]
 * this keeps plain volatile getters for the engine and [StateFlow]s for the UI.
 *
 * Per-app rules:
 *  - blocked apps: every DNS lookup is sinkholed (a full network cut for that app).
 *  - bypassed apps: tracker filtering is skipped (the app is trusted; nothing is blocked).
 */
class SettingsManager private constructor(context: Context) {

    private val prefs = context.applicationContext.getSharedPreferences("settings", Context.MODE_PRIVATE)

    private val _resolver = MutableStateFlow(readResolver())
    val resolver: StateFlow<ResolverConfig> = _resolver.asStateFlow()

    private val _blockedApps = MutableStateFlow(prefs.getStringSet(KEY_BLOCKED_APPS, emptySet())!!.toSet())
    val blockedApps: StateFlow<Set<String>> = _blockedApps.asStateFlow()

    private val _bypassedApps = MutableStateFlow(prefs.getStringSet(KEY_BYPASSED_APPS, emptySet())!!.toSet())
    val bypassedApps: StateFlow<Set<String>> = _bypassedApps.asStateFlow()

    private val _captureMode = MutableStateFlow(readCaptureMode())
    val captureMode: StateFlow<CaptureMode> = _captureMode.asStateFlow()

    // --- Hot-path getters (used by the VPN service) ---
    fun currentResolver(): ResolverConfig = _resolver.value
    fun isAppBlocked(pkg: String): Boolean = pkg in _blockedApps.value
    fun isAppBypassed(pkg: String): Boolean = pkg in _bypassedApps.value
    fun currentCaptureMode(): CaptureMode = _captureMode.value

    // --- Mutations (used by the UI) ---
    fun setResolver(config: ResolverConfig) {
        prefs.edit()
            .putString(KEY_MODE, config.mode.name)
            .putString(KEY_UDP, config.udpServers.joinToString(","))
            .putString(KEY_DOH, config.dohUrl)
            .apply()
        _resolver.value = config
    }

    fun setAppBlocked(pkg: String, blocked: Boolean) {
        _blockedApps.value = mutate(_blockedApps.value, pkg, blocked).also {
            prefs.edit().putStringSet(KEY_BLOCKED_APPS, it).apply()
        }
        if (blocked) setAppBypassed(pkg, false) // block and bypass are mutually exclusive
    }

    fun setAppBypassed(pkg: String, bypassed: Boolean) {
        _bypassedApps.value = mutate(_bypassedApps.value, pkg, bypassed).also {
            prefs.edit().putStringSet(KEY_BYPASSED_APPS, it).apply()
        }
        if (bypassed) setAppBlocked(pkg, false)
    }

    fun setCaptureMode(mode: CaptureMode) {
        prefs.edit().putString(KEY_CAPTURE_MODE, mode.name).apply()
        _captureMode.value = mode
    }

    /** First-run onboarding: shown once, then dismissed permanently. */
    fun isOnboardingSeen(): Boolean = prefs.getBoolean(KEY_ONBOARDING, false)
    fun setOnboardingSeen() = prefs.edit().putBoolean(KEY_ONBOARDING, true).apply()

    private fun readCaptureMode(): CaptureMode =
        runCatching { CaptureMode.valueOf(prefs.getString(KEY_CAPTURE_MODE, CaptureMode.DNS_ONLY.name)!!) }
            .getOrDefault(CaptureMode.DNS_ONLY)

    private fun mutate(set: Set<String>, pkg: String, present: Boolean): Set<String> =
        if (present) set + pkg else set - pkg

    private fun readResolver(): ResolverConfig {
        val mode = runCatching { ResolverMode.valueOf(prefs.getString(KEY_MODE, ResolverMode.UDP.name)!!) }
            .getOrDefault(ResolverMode.UDP)
        val udp = prefs.getString(KEY_UDP, "1.1.1.1,8.8.8.8")!!
            .split(",").map { it.trim() }.filter { it.isNotEmpty() }
        val doh = prefs.getString(KEY_DOH, "https://cloudflare-dns.com/dns-query")!!
        return ResolverConfig(mode, udp.ifEmpty { listOf("1.1.1.1", "8.8.8.8") }, doh)
    }

    companion object {
        private const val KEY_MODE = "resolver_mode"
        private const val KEY_UDP = "resolver_udp"
        private const val KEY_DOH = "resolver_doh"
        private const val KEY_BLOCKED_APPS = "blocked_apps"
        private const val KEY_BYPASSED_APPS = "bypassed_apps"
        private const val KEY_CAPTURE_MODE = "capture_mode"
        private const val KEY_ONBOARDING = "onboarding_seen"

        /** Common DNS-over-HTTPS endpoints offered as presets in the UI. */
        val DOH_PRESETS = linkedMapOf(
            "Cloudflare" to "https://cloudflare-dns.com/dns-query",
            "Google" to "https://dns.google/dns-query",
            "Quad9" to "https://dns.quad9.net/dns-query",
        )

        @Volatile
        private var instance: SettingsManager? = null

        fun get(context: Context): SettingsManager =
            instance ?: synchronized(this) {
                instance ?: SettingsManager(context.applicationContext).also { instance = it }
            }
    }
}
