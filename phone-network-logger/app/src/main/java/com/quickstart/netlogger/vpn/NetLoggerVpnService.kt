package com.quickstart.netlogger.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.OsConstants
import android.util.Log
import androidx.core.app.NotificationCompat
import com.quickstart.netlogger.MainActivity
import com.quickstart.netlogger.R
import com.quickstart.netlogger.blocklist.BlocklistManager
import com.quickstart.netlogger.data.AppInfoResolver
import com.quickstart.netlogger.data.ConnectionEvent
import com.quickstart.netlogger.data.EventCategory
import com.quickstart.netlogger.data.EventKind
import com.quickstart.netlogger.data.AppDatabase
import com.quickstart.netlogger.settings.ResolverMode
import com.quickstart.netlogger.settings.SettingsManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ThreadPoolExecutor
import javax.net.ssl.HttpsURLConnection

/**
 * The capture engine.
 *
 * Strategy: a DNS-filtering VPN. We stand up a TUN interface whose only routed
 * destination is a virtual DNS server ([VIRTUAL_DNS]). Android sends every app's DNS
 * queries there, so they arrive in our TUN while all other traffic keeps flowing over
 * the normal network untouched (the phone's internet is never broken).
 *
 * For each query we:
 *   1. attribute it to an app via [ConnectivityManager.getConnectionOwnerUid] (API 29+),
 *   2. log the domain to the on-device database,
 *   3. if the domain is on the active blocklist and blocking is on, answer NXDOMAIN
 *      (sinkhole) so the connection is never made — this is the tracker block,
 *   4. otherwise forward the query to a real upstream resolver and relay the answer back.
 *
 * This gives a complete per-app domain-level activity log and reliable tracker blocking
 * without root. Full L4 flow capture (bytes, non-DNS connections, port scans) needs a
 * userspace TCP/IP forwarder on top of the same TUN — see the README.
 */
class NetLoggerVpnService : VpnService() {

    private var tun: ParcelFileDescriptor? = null
    @Volatile private var running = false
    private var readThread: Thread? = null
    private lateinit var forwarders: ThreadPoolExecutor
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private lateinit var connectivity: ConnectivityManager
    private lateinit var appResolver: AppInfoResolver
    private lateinit var blocklistManager: BlocklistManager
    private lateinit var settings: SettingsManager
    private val dao by lazy { AppDatabase.get(this).eventDao() }

    private val writeLock = Any()
    private var tunOut: FileOutputStream? = null

    override fun onCreate() {
        super.onCreate()
        connectivity = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        appResolver = AppInfoResolver(this)
        blocklistManager = BlocklistManager.get(this)
        settings = SettingsManager.get(this)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopCapture()
                return START_NOT_STICKY
            }
            else -> startCapture()
        }
        return START_STICKY
    }

    private fun startCapture() {
        if (running) return

        // Enter the foreground immediately: the system requires startForeground() shortly
        // after startForegroundService(), even on the failure path below.
        startForeground(NOTIFICATION_ID, buildNotification())

        val builder = Builder()
            .setSession("Network Logger")
            .setMtu(1500)
            .addAddress(LOCAL_ADDRESS, 24)
            .addRoute(VIRTUAL_DNS, 32)
            .addDnsServer(VIRTUAL_DNS)
            .setBlocking(true)

        // Don't capture our own DNS — avoids a feedback loop with the upstream forwarder.
        runCatching { builder.addDisallowedApplication(packageName) }

        val descriptor = runCatching { builder.establish() }.getOrNull()
        if (descriptor == null) {
            Log.e(TAG, "Failed to establish VPN interface")
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return
        }
        tun = descriptor
        tunOut = FileOutputStream(descriptor.fileDescriptor)
        running = true

        forwarders = Executors.newFixedThreadPool(8) as ThreadPoolExecutor
        _runningState.value = true

        readThread = Thread({ readLoop(descriptor) }, "netlogger-tun").also { it.start() }
        Log.i(TAG, "Capture started")
    }

    private fun readLoop(descriptor: ParcelFileDescriptor) {
        val input = FileInputStream(descriptor.fileDescriptor)
        val buffer = ByteArray(32767)
        while (running) {
            val n = try {
                input.read(buffer)
            } catch (t: Throwable) {
                if (running) Log.w(TAG, "TUN read error: ${t.message}")
                break
            }
            if (n <= 0) continue
            val packet = buffer.copyOf(n)
            handlePacket(packet, n)
        }
    }

    private fun handlePacket(packet: ByteArray, length: Int) {
        val udp = Ip.parseUdp4(packet, length) ?: return
        if (udp.destPort != 53) return // only DNS is routed here

        val question = Dns.parseQuestion(udp.payload)
        val domain = question?.name ?: return
        val uid = resolveUid(udp)
        val identity = appResolver.resolve(uid)
        val pkg = identity.packageName

        // Per-app full block: sinkhole every lookup this app makes.
        if (pkg != null && settings.isAppBlocked(pkg)) {
            writeResponse(udp, Dns.buildNxDomain(udp.payload))
            logEvent(
                kind = EventKind.DNS_BLOCKED,
                domain = domain,
                uid = uid,
                pkg = pkg,
                label = identity.label,
                remote = null,
                blocked = true,
                category = EventCategory.APP_BLOCKED,
            )
            return
        }

        // Bypassed apps skip tracker filtering entirely.
        val bypassed = pkg != null && settings.isAppBypassed(pkg)
        val blocked = !bypassed &&
            blocklistManager.isBlockingEnabled() &&
            blocklistManager.current().isBlocked(domain)

        if (blocked) {
            val response = Dns.buildNxDomain(udp.payload)
            writeResponse(udp, response)
            logEvent(
                kind = EventKind.DNS_BLOCKED,
                domain = domain,
                uid = uid,
                pkg = pkg,
                label = identity.label,
                remote = null,
                blocked = true,
                category = EventCategory.TRACKER,
            )
            return
        }

        // Allowed: forward to a real resolver on a worker thread and relay the answer.
        forwarders.execute {
            val answer = forwardUpstream(udp.payload)
            if (answer != null) {
                writeResponse(udp, answer)
            }
            logEvent(
                kind = EventKind.DNS_ALLOWED,
                domain = domain,
                uid = uid,
                pkg = identity.packageName,
                label = identity.label,
                remote = answer?.let { Dns.firstAnswerIpv4(it) },
                blocked = false,
                category = EventCategory.NORMAL,
            )
        }
    }

    private fun resolveUid(udp: Ip.Udp4): Int {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return -1
        return runCatching {
            val local = InetSocketAddress(InetAddress.getByAddress(udp.sourceIp), udp.sourcePort)
            val remote = InetSocketAddress(InetAddress.getByAddress(udp.destIp), udp.destPort)
            connectivity.getConnectionOwnerUid(OsConstants.IPPROTO_UDP, local, remote)
        }.getOrDefault(-1)
    }

    private fun forwardUpstream(query: ByteArray): ByteArray? {
        val config = settings.currentResolver()
        return when (config.mode) {
            ResolverMode.DOH -> forwardDoh(query, config.dohUrl)
            ResolverMode.UDP -> forwardUdp(query, config.udpServers)
        }
    }

    private fun forwardUdp(query: ByteArray, servers: List<String>): ByteArray? {
        for (resolver in servers) {
            val response = runCatching {
                DatagramSocket().use { socket ->
                    protect(socket)
                    socket.soTimeout = 5_000
                    val server = InetAddress.getByName(resolver)
                    socket.send(DatagramPacket(query, query.size, server, 53))
                    val buf = ByteArray(4096)
                    val reply = DatagramPacket(buf, buf.size)
                    socket.receive(reply)
                    buf.copyOf(reply.length)
                }
            }.getOrNull()
            if (response != null) return response
        }
        return null
    }

    /**
     * RFC 8484 DNS-over-HTTPS: POST the raw DNS wire query as application/dns-message and
     * read back the wire response. Because only the virtual DNS server IP is routed into
     * the TUN, this HTTPS request travels over the normal network and does not loop back.
     */
    private fun forwardDoh(query: ByteArray, url: String): ByteArray? {
        return runCatching {
            val conn = (URL(url).openConnection() as HttpsURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 5_000
                readTimeout = 5_000
                doOutput = true
                setRequestProperty("Content-Type", "application/dns-message")
                setRequestProperty("Accept", "application/dns-message")
            }
            conn.outputStream.use { it.write(query) }
            if (conn.responseCode !in 200..299) return null
            conn.inputStream.use { it.readBytes() }
        }.getOrNull()
    }

    private fun writeResponse(query: Ip.Udp4, dnsResponse: ByteArray) {
        // Reply comes from the virtual DNS server back to the app.
        val packet = Ip.buildUdp4(
            sourceIp = query.destIp,
            destIp = query.sourceIp,
            sourcePort = 53,
            destPort = query.sourcePort,
            payload = dnsResponse,
        )
        val out = tunOut ?: return
        try {
            synchronized(writeLock) { out.write(packet) }
        } catch (t: Throwable) {
            if (running) Log.w(TAG, "TUN write error: ${t.message}")
        }
    }

    private fun logEvent(
        kind: String,
        domain: String?,
        uid: Int,
        pkg: String?,
        label: String?,
        remote: String?,
        blocked: Boolean,
        category: String,
    ) {
        val event = ConnectionEvent(
            timestamp = System.currentTimeMillis(),
            kind = kind,
            domain = domain,
            uid = uid,
            packageName = pkg,
            appLabel = label,
            remoteAddress = remote,
            protocol = "UDP",
            blocked = blocked,
            category = category,
        )
        scope.launch { runCatching { dao.insert(event) } }
    }

    private fun stopCapture() {
        if (!running && tun == null) {
            stopSelf()
            return
        }
        running = false
        _runningState.value = false
        readThread?.interrupt()
        runCatching { if (::forwarders.isInitialized) forwarders.shutdownNow() }
        runCatching { tunOut?.close() }
        runCatching { tun?.close() }
        tun = null
        tunOut = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        Log.i(TAG, "Capture stopped")
    }

    override fun onDestroy() {
        running = false
        _runningState.value = false
        scope.cancel()
        super.onDestroy()
    }

    override fun onRevoke() {
        // Another VPN app took over, or the user revoked consent.
        stopCapture()
        super.onRevoke()
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.vpn_channel_name),
            NotificationManager.IMPORTANCE_LOW,
        ).apply { setShowBadge(false) }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val openApp = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.vpn_notification_title))
            .setContentText(getString(R.string.vpn_notification_text))
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentIntent(openApp)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()
    }

    companion object {
        private const val TAG = "NetLoggerVpn"
        private const val CHANNEL_ID = "capture_status"
        private const val NOTIFICATION_ID = 1001

        const val ACTION_START = "com.quickstart.netlogger.START"
        const val ACTION_STOP = "com.quickstart.netlogger.STOP"

        private const val LOCAL_ADDRESS = "10.111.222.3"
        private const val VIRTUAL_DNS = "10.111.222.2"

        private val _runningState = MutableStateFlow(false)
        val runningState: StateFlow<Boolean> = _runningState.asStateFlow()

        fun start(context: Context) {
            val intent = Intent(context, NetLoggerVpnService::class.java).setAction(ACTION_START)
            context.startForegroundService(intent)
        }

        fun stop(context: Context) {
            val intent = Intent(context, NetLoggerVpnService::class.java).setAction(ACTION_STOP)
            context.startService(intent)
        }
    }
}
