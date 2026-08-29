package com.quickstart.netlogger.privacy

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * A capability the app could exercise if it wanted to. This is a *static* view: it tells
 * you which installed apps CAN use the microphone/camera/etc., which is what a normal
 * (non-root) Android app is able to determine.
 *
 * Detecting *live* use of the mic or camera by another app requires holding a privileged
 * system permission (WATCH_APPOPS) that Play does not grant to normal apps, so it is not
 * possible here. Android surfaces live use itself via the status-bar privacy indicators
 * (Android 12+) and Settings > Privacy > Privacy dashboard; this screen complements that
 * by showing the full standing inventory of who *could* access what.
 */
enum class SensitiveCategory(val label: String, val description: String) {
    MICROPHONE("Microphone", "Can record audio"),
    CAMERA("Camera", "Can take photos or video"),
    LOCATION("Location", "Can read GPS / network location"),
    STORAGE("Storage", "Can read files, photos, or media"),
    CONTACTS("Contacts", "Can read your address book"),
    SMS("SMS", "Can read or send text messages"),
    PHONE("Phone / call log", "Can read phone state, numbers, or call log"),
    BODY_SENSORS("Body sensors", "Can read heart-rate / body sensors"),
    NETWORK("Network", "Can open network connections"),
    REMOTE_CONTROL("Remote control / overlay", "Accessibility, screen capture, overlay, or admin — can observe or control the device"),
}

data class AppPermissionInfo(
    val packageName: String,
    val label: String,
    val isSystem: Boolean,
    val categories: Set<SensitiveCategory>,
) {
    val riskScore: Int get() = categories.sumOf { category ->
        when (category) {
            SensitiveCategory.MICROPHONE, SensitiveCategory.CAMERA, SensitiveCategory.REMOTE_CONTROL -> 3
            SensitiveCategory.LOCATION, SensitiveCategory.SMS, SensitiveCategory.CONTACTS -> 2
            else -> 1
        }
    }
}

class PermissionScanner(context: Context) {
    private val pm: PackageManager = context.applicationContext.packageManager

    suspend fun scan(includeSystemApps: Boolean = false): List<AppPermissionInfo> =
        withContext(Dispatchers.IO) {
            val flags = PackageManager.GET_PERMISSIONS
            @Suppress("DEPRECATION")
            val packages: List<PackageInfo> = pm.getInstalledPackages(flags)

            packages.mapNotNull { info ->
                val appInfo = info.applicationInfo ?: return@mapNotNull null
                val isSystem = (appInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0
                if (isSystem && !includeSystemApps) return@mapNotNull null

                val granted = grantedCategories(info)
                if (granted.isEmpty()) return@mapNotNull null

                AppPermissionInfo(
                    packageName = info.packageName,
                    label = runCatching { pm.getApplicationLabel(appInfo).toString() }
                        .getOrDefault(info.packageName),
                    isSystem = isSystem,
                    categories = granted,
                )
            }.sortedByDescending { it.riskScore }
        }

    private fun grantedCategories(info: PackageInfo): Set<SensitiveCategory> {
        val requested = info.requestedPermissions ?: return emptySet()
        val flags = info.requestedPermissionsFlags
        val out = mutableSetOf<SensitiveCategory>()

        requested.forEachIndexed { index, permission ->
            val isGranted = flags == null ||
                (flags[index] and PackageInfo.REQUESTED_PERMISSION_GRANTED) != 0
            val category = CATEGORY_BY_PERMISSION[permission] ?: return@forEachIndexed
            // Runtime-dangerous permissions count only when actually granted; the
            // install-time signals in [ALWAYS_COUNTED] count as soon as they're requested.
            if (isGranted || permission in ALWAYS_COUNTED) {
                out.add(category)
            }
        }
        return out
    }

    companion object {
        private val ALWAYS_COUNTED = setOf(
            "android.permission.SYSTEM_ALERT_WINDOW",
            "android.permission.BIND_ACCESSIBILITY_SERVICE",
            "android.permission.BIND_DEVICE_ADMIN",
            "android.permission.PACKAGE_USAGE_STATS",
            "android.permission.PROJECT_MEDIA",
            "android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION",
            "android.permission.REQUEST_INSTALL_PACKAGES",
            "android.permission.INTERNET",
        )

        private val CATEGORY_BY_PERMISSION: Map<String, SensitiveCategory> = buildMap {
            put("android.permission.RECORD_AUDIO", SensitiveCategory.MICROPHONE)
            put("android.permission.CAMERA", SensitiveCategory.CAMERA)

            put("android.permission.ACCESS_FINE_LOCATION", SensitiveCategory.LOCATION)
            put("android.permission.ACCESS_COARSE_LOCATION", SensitiveCategory.LOCATION)
            put("android.permission.ACCESS_BACKGROUND_LOCATION", SensitiveCategory.LOCATION)

            put("android.permission.READ_EXTERNAL_STORAGE", SensitiveCategory.STORAGE)
            put("android.permission.WRITE_EXTERNAL_STORAGE", SensitiveCategory.STORAGE)
            put("android.permission.MANAGE_EXTERNAL_STORAGE", SensitiveCategory.STORAGE)
            put("android.permission.READ_MEDIA_IMAGES", SensitiveCategory.STORAGE)
            put("android.permission.READ_MEDIA_VIDEO", SensitiveCategory.STORAGE)
            put("android.permission.READ_MEDIA_AUDIO", SensitiveCategory.STORAGE)

            put("android.permission.READ_CONTACTS", SensitiveCategory.CONTACTS)
            put("android.permission.WRITE_CONTACTS", SensitiveCategory.CONTACTS)

            put("android.permission.READ_SMS", SensitiveCategory.SMS)
            put("android.permission.SEND_SMS", SensitiveCategory.SMS)
            put("android.permission.RECEIVE_SMS", SensitiveCategory.SMS)

            put("android.permission.READ_PHONE_STATE", SensitiveCategory.PHONE)
            put("android.permission.READ_PHONE_NUMBERS", SensitiveCategory.PHONE)
            put("android.permission.READ_CALL_LOG", SensitiveCategory.PHONE)
            put("android.permission.WRITE_CALL_LOG", SensitiveCategory.PHONE)
            put("android.permission.PROCESS_OUTGOING_CALLS", SensitiveCategory.PHONE)

            put("android.permission.BODY_SENSORS", SensitiveCategory.BODY_SENSORS)
            put("android.permission.BODY_SENSORS_BACKGROUND", SensitiveCategory.BODY_SENSORS)

            put("android.permission.INTERNET", SensitiveCategory.NETWORK)

            put("android.permission.SYSTEM_ALERT_WINDOW", SensitiveCategory.REMOTE_CONTROL)
            put("android.permission.BIND_ACCESSIBILITY_SERVICE", SensitiveCategory.REMOTE_CONTROL)
            put("android.permission.BIND_DEVICE_ADMIN", SensitiveCategory.REMOTE_CONTROL)
            put("android.permission.PACKAGE_USAGE_STATS", SensitiveCategory.REMOTE_CONTROL)
            put("android.permission.PROJECT_MEDIA", SensitiveCategory.REMOTE_CONTROL)
            put("android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION", SensitiveCategory.REMOTE_CONTROL)
            put("android.permission.REQUEST_INSTALL_PACKAGES", SensitiveCategory.REMOTE_CONTROL)
        }
    }
}
