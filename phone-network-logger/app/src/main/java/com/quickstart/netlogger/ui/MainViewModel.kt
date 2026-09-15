package com.quickstart.netlogger.ui

import android.app.Application
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.quickstart.netlogger.blocklist.BlocklistManager
import com.quickstart.netlogger.data.AppDatabase
import com.quickstart.netlogger.data.LogExporter
import com.quickstart.netlogger.settings.CaptureMode
import com.quickstart.netlogger.settings.ResolverConfig
import com.quickstart.netlogger.settings.SettingsManager
import com.quickstart.netlogger.vpn.NetLoggerVpnService
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class MainViewModel(app: Application) : AndroidViewModel(app) {
    private val dao = AppDatabase.get(app).eventDao()
    private val blocklistManager = BlocklistManager.get(app)
    private val settingsManager = SettingsManager.get(app)

    val captureRunning: StateFlow<Boolean> = NetLoggerVpnService.runningState
    val blockingEnabled: StateFlow<Boolean> = blocklistManager.blockingEnabled
    val blocklist = blocklistManager.blocklist

    // Settings-backed state.
    val resolver: StateFlow<ResolverConfig> = settingsManager.resolver
    val blockedApps: StateFlow<Set<String>> = settingsManager.blockedApps
    val bypassedApps: StateFlow<Set<String>> = settingsManager.bypassedApps
    val captureMode: StateFlow<CaptureMode> = settingsManager.captureMode

    val totalCount = dao.totalCount().started(0)
    val blockedCount = dao.blockedCount().started(0)
    val recentEvents = dao.recent(500).started(emptyList())
    val trafficByApp = dao.trafficByApp().started(emptyList())
    val topBlockedDomains = dao.topBlockedDomains().started(emptyList())

    fun setBlockingEnabled(enabled: Boolean) = blocklistManager.setBlockingEnabled(enabled)

    fun setResolver(config: ResolverConfig) = settingsManager.setResolver(config)

    fun setAppBlocked(pkg: String, blocked: Boolean) = settingsManager.setAppBlocked(pkg, blocked)

    fun setAppBypassed(pkg: String, bypassed: Boolean) = settingsManager.setAppBypassed(pkg, bypassed)

    fun setCaptureMode(mode: CaptureMode) = settingsManager.setCaptureMode(mode)

    fun clearLogs() = viewModelScope.launch { dao.clear() }

    /** Export the log to CSV and open the share sheet. */
    fun exportLogs(context: Context) = viewModelScope.launch {
        runCatching {
            val uri = LogExporter.exportCsv(context)
            LogExporter.share(context, uri)
        }
    }

    val sources: List<String> get() = blocklistManager.sources

    fun addSource(url: String) {
        blocklistManager.addSource(url)
        refreshBlocklist()
    }

    fun removeSource(url: String) {
        blocklistManager.removeSource(url)
        refreshBlocklist()
    }

    fun refreshBlocklist() = viewModelScope.launch { blocklistManager.refresh() }

    private fun <T> kotlinx.coroutines.flow.Flow<T>.started(initial: T): StateFlow<T> =
        stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), initial)
}
