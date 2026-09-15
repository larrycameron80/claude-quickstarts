package com.quickstart.netlogger.ui

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.OpenInNew
import androidx.compose.material.icons.filled.PrivacyTip
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.quickstart.netlogger.data.ConnectionEvent
import com.quickstart.netlogger.data.EventCategory
import com.quickstart.netlogger.data.EventKind
import com.quickstart.netlogger.privacy.AppPermissionInfo
import com.quickstart.netlogger.privacy.SensitiveCategory
import com.quickstart.netlogger.settings.CaptureMode
import com.quickstart.netlogger.settings.ResolverMode
import com.quickstart.netlogger.settings.SettingsManager
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.getDefault())

/* ---------------------------------------------------------------------------
 * Dashboard
 * ------------------------------------------------------------------------- */

@Composable
fun DashboardScreen(
    vm: MainViewModel,
    onEnableCapture: () -> Unit,
    onDisableCapture: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val running by vm.captureRunning.collectAsStateWithLifecycle()
    val blockingEnabled by vm.blockingEnabled.collectAsStateWithLifecycle()
    val total by vm.totalCount.collectAsStateWithLifecycle()
    val blocked by vm.blockedCount.collectAsStateWithLifecycle()
    val blocklist by vm.blocklist.collectAsStateWithLifecycle()
    val captureMode by vm.captureMode.collectAsStateWithLifecycle()
    val fullCapture = captureMode == CaptureMode.FULL

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { ScreenTitle("Network Logger") }

        item {
            ElevatedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp)) {
                    Text(
                        if (running) "Capture is running" else "Capture is off",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        when {
                            running && fullCapture ->
                                "Full capture: logging every connection and watching for port scans."
                            running ->
                                "Inspecting DNS for every app and sinkholing trackers."
                            else ->
                                "Turn on to route traffic through the logger. Android will ask for VPN permission."
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.7f),
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        "Mode: " + if (fullCapture) "Full capture" else "DNS only",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.55f),
                    )
                    Spacer(Modifier.height(16.dp))
                    if (running) {
                        OutlinedButton(onClick = onDisableCapture, modifier = Modifier.fillMaxWidth()) {
                            Text("Stop capture")
                        }
                    } else {
                        Button(onClick = onEnableCapture, modifier = Modifier.fillMaxWidth()) {
                            Text("Start capture")
                        }
                    }
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatCard("Lookups", total.toString(), Modifier.weight(1f))
                StatCard("Blocked", blocked.toString(), Modifier.weight(1f), MaterialTheme.colorScheme.error)
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatCard("Block rules", blocklist.size.toString(), Modifier.weight(1f))
                StatCard("Blocking", if (blockingEnabled) "On" else "Off", Modifier.weight(1f))
            }
        }

        item {
            InfoBanner(
                "How it works",
                "This logger uses Android's VpnService — no root needed. In DNS-only mode it " +
                    "records every domain each app resolves and blocks trackers by returning " +
                    "NXDOMAIN. Switch to Full capture in Settings to also log every TCP/UDP " +
                    "connection and detect port scans, relaying traffic through a userspace " +
                    "forwarder so your connection keeps working.",
            )
        }
    }
}

/* ---------------------------------------------------------------------------
 * Traffic log
 * ------------------------------------------------------------------------- */

@Composable
fun TrafficScreen(vm: MainViewModel, modifier: Modifier = Modifier) {
    val events by vm.recentEvents.collectAsStateWithLifecycle()

    val context = LocalContext.current
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(16.dp, 16.dp, 16.dp, 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            ScreenTitle("Traffic log")
            Row {
                TextButton(onClick = { vm.exportLogs(context) }, enabled = events.isNotEmpty()) { Text("Export") }
                TextButton(onClick = { vm.clearLogs() }) { Text("Clear") }
            }
        }
        if (events.isEmpty()) {
            EmptyState("No activity captured yet.\nStart capture from the Dashboard.")
        } else {
            LazyColumn(
                contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp, 4.dp, 16.dp, 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(events, key = { it.id }) { EventRow(it) }
            }
        }
    }
}

@Composable
private fun EventRow(event: ConnectionEvent) {
    val isScan = event.kind == EventKind.PORT_SCAN
    val isConnection = event.category == EventCategory.CONNECTION
    val accent = when {
        isScan -> Color(0xFFB4234B)
        event.blocked -> MaterialTheme.colorScheme.error
        else -> MaterialTheme.colorScheme.primary
    }
    // Primary line: the domain for DNS, remote endpoint for connections, alert for scans.
    val title = when {
        isScan -> "⚠ Port scan by ${event.appLabel ?: "app"}"
        event.domain != null -> event.domain
        event.remoteAddress != null -> "${event.remoteAddress}:${event.remotePort}"
        else -> "(unknown)"
    }
    val subtitle = when {
        isScan -> event.domain ?: "many ports contacted"
        isConnection -> "${event.appLabel ?: "unknown app"}  ·  ${event.protocol}"
        else -> buildString {
            append(event.appLabel ?: "unknown app")
            event.remoteAddress?.let { append("  →  $it") }
        }
    }
    Card(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = when {
                    isScan -> Icons.Filled.PrivacyTip
                    event.blocked -> Icons.Filled.Block
                    isConnection -> Icons.Filled.Wifi
                    else -> Icons.Filled.CheckCircle
                },
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(20.dp),
            )
            Spacer(Modifier.size(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    title,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = if (isScan) FontFamily.Default else FontFamily.Monospace,
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
                )
            }
            Text(
                timeFormat.format(Date(event.timestamp)),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.5f),
            )
        }
    }
}

/* ---------------------------------------------------------------------------
 * Trackers / blocklist
 * ------------------------------------------------------------------------- */

@Composable
fun TrackersScreen(vm: MainViewModel, modifier: Modifier = Modifier) {
    val blockingEnabled by vm.blockingEnabled.collectAsStateWithLifecycle()
    val blocklist by vm.blocklist.collectAsStateWithLifecycle()
    val topBlocked by vm.topBlockedDomains.collectAsStateWithLifecycle()
    var newSource by rememberSaveable { mutableStateOf("") }
    val sources = remember(blocklist) { vm.sources }

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { ScreenTitle("Tracker blocking") }

        item {
            Card(Modifier.fillMaxWidth()) {
                Row(
                    Modifier.padding(16.dp).fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Block trackers", fontWeight = FontWeight.SemiBold)
                        Text(
                            "${blocklist.size} domains sinkholed",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
                        )
                    }
                    Switch(checked = blockingEnabled, onCheckedChange = { vm.setBlockingEnabled(it) })
                }
            }
        }

        item {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                SectionHeader("Blocklist sources")
                IconButton(onClick = { vm.refreshBlocklist() }) {
                    Icon(Icons.Filled.Refresh, contentDescription = "Refresh")
                }
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = newSource,
                    onValueChange = { newSource = it },
                    label = { Text("Add hosts-list URL") },
                    placeholder = { Text("https://…/hosts.txt") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = {
                        if (newSource.isNotBlank()) {
                            vm.addSource(newSource.trim())
                            newSource = ""
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("Add & refresh") }
            }
        }

        if (sources.isEmpty()) {
            item {
                Text(
                    "Only the bundled starter list is active. Add community lists like " +
                        "StevenBlack or AdGuard above.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
                )
            }
        } else {
            items(sources, key = { it }) { source ->
                Card(Modifier.fillMaxWidth()) {
                    Row(
                        Modifier.padding(12.dp).fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            source,
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = FontFamily.Monospace,
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(onClick = { vm.removeSource(source) }) { Text("Remove") }
                    }
                }
            }
        }

        item { SectionHeader("Most-blocked domains") }
        if (topBlocked.isEmpty()) {
            item {
                Text(
                    "Nothing blocked yet.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
                )
            }
        } else {
            items(topBlocked, key = { it.domain ?: "" }) { row ->
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        row.domain ?: "(unknown)",
                        fontFamily = FontFamily.Monospace,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f),
                    )
                    Text("×${row.hits}", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

/* ---------------------------------------------------------------------------
 * Privacy dashboard
 * ------------------------------------------------------------------------- */

@Composable
fun PrivacyScreen(vm: PrivacyViewModel, modifier: Modifier = Modifier) {
    val state by vm.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val visible = remember(state.apps, state.filter) { vm.visibleApps() }

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { ScreenTitle("Privacy & permissions") }

        item {
            InfoBanner(
                "What this can and can't see",
                "This shows which installed apps CAN use the microphone, camera, location, " +
                    "storage, and other sensitive capabilities — the full standing inventory. " +
                    "Detecting the moment another app actually turns on the mic or camera needs " +
                    "privileged system access Android does not grant to normal apps; use the OS " +
                    "privacy indicators and dashboard for live use.",
            )
        }

        item {
            OutlinedButton(
                onClick = {
                    runCatching {
                        context.startActivity(
                            Intent(Settings.ACTION_PRIVACY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                        )
                    }
                },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(Icons.Filled.OpenInNew, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(8.dp))
                Text("Open system privacy dashboard")
            }
        }

        item {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text("Include system apps", style = MaterialTheme.typography.bodyMedium)
                Switch(checked = state.includeSystem, onCheckedChange = { vm.toggleSystem(it) })
            }
        }

        item {
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                FilterChip(
                    selected = state.filter == null,
                    onClick = { vm.setFilter(null) },
                    label = { Text("All (${state.apps.size})") },
                )
                SensitiveCategory.entries.forEach { category ->
                    val count = vm.countFor(category)
                    if (count > 0) {
                        FilterChip(
                            selected = state.filter == category,
                            onClick = { vm.setFilter(if (state.filter == category) null else category) },
                            label = { Text("${category.label} ($count)") },
                        )
                    }
                }
            }
        }

        if (state.loading) {
            item { Text("Scanning installed apps…", color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f)) }
        }

        items(visible, key = { it.packageName }) { app -> AppPermissionRow(app) }
    }
}

@Composable
private fun AppPermissionRow(app: AppPermissionInfo) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(app.label, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                RiskDot(app.riskScore)
            }
            Text(
                app.packageName,
                style = MaterialTheme.typography.labelSmall,
                fontFamily = FontFamily.Monospace,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.5f),
            )
            Spacer(Modifier.height(8.dp))
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                app.categories.sortedByDescending { it.ordinal }.forEach { category ->
                    AssistChip(
                        onClick = {},
                        label = { Text(category.label, style = MaterialTheme.typography.labelSmall) },
                        colors = AssistChipDefaults.assistChipColors(
                            containerColor = categoryColor(category).copy(alpha = 0.15f),
                            labelColor = categoryColor(category),
                        ),
                    )
                }
            }
        }
    }
}

@Composable
private fun RiskDot(score: Int) {
    val color = when {
        score >= 6 -> MaterialTheme.colorScheme.error
        score >= 3 -> Color(0xFFE08600)
        else -> MaterialTheme.colorScheme.primary
    }
    Card(
        colors = CardDefaults.cardColors(containerColor = color.copy(alpha = 0.15f)),
        shape = RoundedCornerShape(50),
    ) {
        Text(
            "risk $score",
            color = color,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
}

@Composable
private fun categoryColor(category: SensitiveCategory): Color = when (category) {
    SensitiveCategory.MICROPHONE, SensitiveCategory.CAMERA -> MaterialTheme.colorScheme.error
    SensitiveCategory.REMOTE_CONTROL -> Color(0xFFB4234B)
    SensitiveCategory.LOCATION, SensitiveCategory.SMS, SensitiveCategory.CONTACTS -> Color(0xFFE08600)
    else -> MaterialTheme.colorScheme.primary
}

/* ---------------------------------------------------------------------------
 * Settings: upstream resolver + per-app rules
 * ------------------------------------------------------------------------- */

@Composable
fun SettingsScreen(vm: MainViewModel, modifier: Modifier = Modifier) {
    val resolver by vm.resolver.collectAsStateWithLifecycle()
    val blockedApps by vm.blockedApps.collectAsStateWithLifecycle()
    val bypassedApps by vm.bypassedApps.collectAsStateWithLifecycle()
    val apps by vm.trafficByApp.collectAsStateWithLifecycle()
    val captureMode by vm.captureMode.collectAsStateWithLifecycle()
    val running by vm.captureRunning.collectAsStateWithLifecycle()
    var udpText by rememberSaveable(resolver.mode) { mutableStateOf(resolver.udpServers.joinToString(", ")) }
    var dohText by rememberSaveable(resolver.mode) { mutableStateOf(resolver.dohUrl) }

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { ScreenTitle("Settings") }

        item { SectionHeader("Capture mode") }
        item {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(8.dp)) {
                    ResolverOption(
                        selected = captureMode == CaptureMode.DNS_ONLY,
                        title = "DNS only (recommended)",
                        subtitle = "Logs every domain and blocks trackers. Other traffic is untouched.",
                        onClick = { vm.setCaptureMode(CaptureMode.DNS_ONLY) },
                    )
                    ResolverOption(
                        selected = captureMode == CaptureMode.FULL,
                        title = "Full capture (experimental)",
                        subtitle = "Logs every TCP/UDP connection and detects port scans by routing all " +
                            "IPv4 traffic through a userspace forwarder. Heavier on battery.",
                        onClick = { vm.setCaptureMode(CaptureMode.FULL) },
                    )
                    if (running) {
                        Text(
                            "Restart capture from the Dashboard to apply a mode change.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.error,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp),
                        )
                    }
                }
            }
        }

        item { SectionHeader("Upstream resolver") }
        item {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(8.dp)) {
                    ResolverOption(
                        selected = resolver.mode == ResolverMode.UDP,
                        title = "Plaintext DNS (UDP)",
                        subtitle = "Fast, unencrypted",
                        onClick = { vm.setResolver(resolver.copy(mode = ResolverMode.UDP)) },
                    )
                    if (resolver.mode == ResolverMode.UDP) {
                        OutlinedTextField(
                            value = udpText,
                            onValueChange = { udpText = it },
                            label = { Text("Resolver IPs (comma-separated)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp),
                        )
                        Button(
                            onClick = {
                                val servers = udpText.split(",").map { it.trim() }.filter { it.isNotEmpty() }
                                if (servers.isNotEmpty()) vm.setResolver(resolver.copy(udpServers = servers))
                            },
                            modifier = Modifier.fillMaxWidth().padding(8.dp),
                        ) { Text("Save resolvers") }
                    }

                    ResolverOption(
                        selected = resolver.mode == ResolverMode.DOH,
                        title = "DNS-over-HTTPS",
                        subtitle = "Encrypted; hides lookups from the network",
                        onClick = { vm.setResolver(resolver.copy(mode = ResolverMode.DOH)) },
                    )
                    if (resolver.mode == ResolverMode.DOH) {
                        Row(
                            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            SettingsManager.DOH_PRESETS.forEach { (name, url) ->
                                FilterChip(
                                    selected = dohText == url,
                                    onClick = { dohText = url; vm.setResolver(resolver.copy(dohUrl = url)) },
                                    label = { Text(name) },
                                )
                            }
                        }
                        OutlinedTextField(
                            value = dohText,
                            onValueChange = { dohText = it },
                            label = { Text("DoH endpoint URL") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().padding(8.dp),
                        )
                        Button(
                            onClick = { if (dohText.isNotBlank()) vm.setResolver(resolver.copy(dohUrl = dohText.trim())) },
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp),
                        ) { Text("Save endpoint") }
                    }
                }
            }
        }

        item { SectionHeader("Per-app rules") }
        item {
            Text(
                "Block cuts an app's network at the DNS layer; Bypass exempts it from tracker " +
                    "filtering. Apps appear here once they've made a lookup.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
            )
        }

        val ruleApps = apps.filter { it.packageName != null }
        if (ruleApps.isEmpty()) {
            item {
                Text(
                    "No apps observed yet. Start capture and use your phone.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
                )
            }
        } else {
            items(ruleApps, key = { it.packageName!! }) { app ->
                val pkg = app.packageName!!
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text(app.appLabel ?: pkg, fontWeight = FontWeight.SemiBold)
                        Text(
                            "${app.total} lookups · ${app.blocked} blocked",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.55f),
                        )
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(
                                selected = pkg in blockedApps,
                                onClick = { vm.setAppBlocked(pkg, pkg !in blockedApps) },
                                label = { Text("Block") },
                            )
                            FilterChip(
                                selected = pkg in bypassedApps,
                                onClick = { vm.setAppBypassed(pkg, pkg !in bypassedApps) },
                                label = { Text("Bypass") },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ResolverOption(selected: Boolean, title: String, subtitle: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = selected, onClick = onClick)
        Spacer(Modifier.size(4.dp))
        Column {
            Text(title, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium)
            Text(
                subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
            )
        }
    }
}

/* ---------------------------------------------------------------------------
 * First-run onboarding
 * ------------------------------------------------------------------------- */

@Composable
fun OnboardingScreen(onDone: () -> Unit, modifier: Modifier = Modifier) {
    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Text(
                "Network Logger",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
            )
        }
        item {
            Text(
                "A private, on-device look at what every app on your phone talks to — no root, " +
                    "nothing leaves your device.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.8f),
            )
        }
        item { OnboardingPoint("🛡", "Block trackers", "Lookups to known trackers are sinkholed, so those connections are never made.") }
        item { OnboardingPoint("📇", "See every connection", "DNS-only mode logs each domain; Full capture logs every TCP/UDP connection and flags port scans.") }
        item { OnboardingPoint("🔍", "Privacy inventory", "See which installed apps can reach the mic, camera, location and more, ranked by risk.") }
        item {
            OnboardingPoint(
                "⚖️",
                "Honest about limits",
                "A sandboxed app can't detect the moment another app uses the mic or camera — that " +
                    "needs privileged system access Android doesn't grant. Use the OS privacy dashboard for that.",
            )
        }
        item {
            Button(onClick = onDone, modifier = Modifier.fillMaxWidth()) {
                Text("Get started")
            }
        }
        item {
            Text(
                "Use only on devices you own or are authorized to manage.",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.55f),
            )
        }
    }
}

@Composable
private fun OnboardingPoint(emoji: String, title: String, body: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(emoji, style = MaterialTheme.typography.headlineSmall)
        Column {
            Text(title, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.titleSmall)
            Text(
                body,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.7f),
            )
        }
    }
}

/* ---------------------------------------------------------------------------
 * Shared components
 * ------------------------------------------------------------------------- */

@Composable
private fun ScreenTitle(text: String) {
    Text(text, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
}

@Composable
private fun SectionHeader(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier.padding(top = 8.dp),
    )
}

@Composable
private fun StatCard(label: String, value: String, modifier: Modifier = Modifier, valueColor: Color = MaterialTheme.colorScheme.primary) {
    Card(modifier) {
        Column(Modifier.padding(16.dp)) {
            Text(value, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = valueColor)
            Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f))
        }
    }
}

@Composable
private fun InfoBanner(title: String, body: String) {
    Card(
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.10f),
        ),
    ) {
        Column(Modifier.padding(16.dp)) {
            Text(title, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleSmall)
            Spacer(Modifier.height(4.dp))
            Text(body, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.8f))
        }
    }
}

@Composable
private fun EmptyState(text: String) {
    Column(
        Modifier.fillMaxWidth().padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f),
        )
    }
}
