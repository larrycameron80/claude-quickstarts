package com.quickstart.netlogger

import android.app.Application
import com.quickstart.netlogger.blocklist.BlocklistManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class NetLoggerApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Build the initial blocklist (bundled + any cached remote lists) so blocking is
        // ready the moment the user enables capture.
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            runCatching { BlocklistManager.get(this@NetLoggerApp).refresh() }
        }
    }
}
