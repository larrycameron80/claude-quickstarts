package com.quickstart.netlogger

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.PrivacyTip
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.core.content.ContextCompat
import com.quickstart.netlogger.settings.SettingsManager
import com.quickstart.netlogger.ui.DashboardScreen
import com.quickstart.netlogger.ui.MainViewModel
import com.quickstart.netlogger.ui.OnboardingScreen
import com.quickstart.netlogger.ui.PrivacyScreen
import com.quickstart.netlogger.ui.PrivacyViewModel
import com.quickstart.netlogger.ui.SettingsScreen
import com.quickstart.netlogger.ui.TrackersScreen
import com.quickstart.netlogger.ui.TrafficScreen
import com.quickstart.netlogger.ui.theme.NetLoggerTheme
import com.quickstart.netlogger.vpn.NetLoggerVpnService

class MainActivity : ComponentActivity() {

    private val mainViewModel: MainViewModel by viewModels()
    private val privacyViewModel: PrivacyViewModel by viewModels()

    private val vpnConsentLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            NetLoggerVpnService.start(this)
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { /* Capture works regardless; the notification just won't show if denied. */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        maybeRequestNotificationPermission()

        val settings = SettingsManager.get(this)

        setContent {
            NetLoggerTheme {
                Surface {
                    var onboarded by remember { mutableStateOf(settings.isOnboardingSeen()) }
                    if (!onboarded) {
                        OnboardingScreen(onDone = {
                            settings.setOnboardingSeen()
                            onboarded = true
                        })
                    } else {
                        NetLoggerRoot(
                            mainViewModel = mainViewModel,
                            privacyViewModel = privacyViewModel,
                            onEnableCapture = ::enableCapture,
                            onDisableCapture = { NetLoggerVpnService.stop(this) },
                        )
                    }
                }
            }
        }
    }

    /** Ask the OS for VPN consent (once), then start the capture service. */
    private fun enableCapture() {
        val prepareIntent: Intent? = VpnService.prepare(this)
        if (prepareIntent != null) {
            vpnConsentLauncher.launch(prepareIntent)
        } else {
            NetLoggerVpnService.start(this)
        }
    }

    private fun maybeRequestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
}

private enum class Tab(val label: String, val icon: ImageVector) {
    DASHBOARD("Dashboard", Icons.Filled.Dashboard),
    TRAFFIC("Traffic", Icons.Filled.Wifi),
    TRACKERS("Trackers", Icons.Filled.Block),
    PRIVACY("Privacy", Icons.Filled.PrivacyTip),
    SETTINGS("Settings", Icons.Filled.Settings),
}

@Composable
private fun NetLoggerRoot(
    mainViewModel: MainViewModel,
    privacyViewModel: PrivacyViewModel,
    onEnableCapture: () -> Unit,
    onDisableCapture: () -> Unit,
) {
    var tab by remember { mutableStateOf(Tab.DASHBOARD) }

    Scaffold(
        bottomBar = {
            NavigationBar {
                Tab.entries.forEach { entry ->
                    NavigationBarItem(
                        selected = tab == entry,
                        onClick = { tab = entry },
                        icon = { Icon(entry.icon, contentDescription = entry.label) },
                        label = { Text(entry.label) },
                    )
                }
            }
        },
    ) { padding ->
        val content = Modifier.padding(padding)
        when (tab) {
            Tab.DASHBOARD -> DashboardScreen(mainViewModel, onEnableCapture, onDisableCapture, content)
            Tab.TRAFFIC -> TrafficScreen(mainViewModel, content)
            Tab.TRACKERS -> TrackersScreen(mainViewModel, content)
            Tab.PRIVACY -> PrivacyScreen(privacyViewModel, content)
            Tab.SETTINGS -> SettingsScreen(mainViewModel, content)
        }
    }
}
