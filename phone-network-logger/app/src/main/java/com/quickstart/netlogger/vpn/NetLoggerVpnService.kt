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
import com.quickstart.netlogger.settings.CaptureMode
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
 * The capture engine, with two modes (see [CaptureMode]):
 *
 * **DNS-only (default).** A DNS-filtering VPN. The TUN routes only the virtual DNS server
 * ([VIRTUAL_DNS]); every app's DNS queries arrive here while all other traffic keeps
 * flowing over the normal network untouched. For each query we attribute it to an app,
 * log the domain, sinkhole it with `NXDOMAIN` if it's a tracker, else forward to a real
 * resolver. Proven and low-risk — the phone's internet is never bottlenecked.
 *
 * **Full capture (opt-in).** The TUN routes all IPv4 traffic. Every TCP connection and
 * UDP flow is attributed, logged, and fed to a port-scan detector, then relayed to the
 * real network by a userspace forwarder ([TcpForwarder] / [UdpForwarder]) so connectivity
 * is preserved. DNS is still filtered on the way through. Heavier, and the userspace
 * forwarder is the experimental part of the app.
 */
class NetLoggerVpnService : VpnService() {

    private var tun: ParcelFileDescriptor? = null
    @Volatile private var running = false
    @Volatile private var fullMode = false
    private var readThread: Thread? = null
    private lateinit var forwarders: ThreadPoolExecutor
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private lateinit var connectivity: ConnectivityManager
    private lateinit var appResolver: AppInfoResolver
    private lateinit var blocklistManager: BlocklistManager
    private lateinit var settings: SettingsManager
    private val dao by lazy { AppDatabase.get(this).eventDao() }

    // Full-capture engine (null in DNS-only mode).
    private var flowTracker: FlowTracker? = null
    private var udpForwarder: UdpForwarder? = null
    private var tcpForwarder: TcpForwarder? = null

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

        fullMode = settings.currentCaptureMode() == CaptureMode.FULL

        val builder = Builder()
            .setSession("Network Logger")
            .setMtu(MTU)
            .addAddress(LOCAL_ADDRESS, 24)
            .addDnsServer(VIRTUAL_DNS)
            .setBlocking(true)

        if (fullMode) {
            builder.addRoute("0.0.0.0", 0) // all IPv4 into the TUN
        } else {
            builder.addRoute(VIRTUAL_DNS, 32) // only the virtual DNS server
        }

        // Don't capture our own traffic — avoids a feedback loop with the forwarders.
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
        if (fullMode) startFullEngine()
        _runningState.value = true

        readThread = Thread({ readLoop(descriptor) }, "netlogger-tun").also { it.start() }
        Log.i(TAG, "Capture started (mode=${if (fullMode) "FULL" else "DNS_ONLY"})")
    }

    private fun startFullEngine() {
        flowTracker = FlowTracker()
        udpForwarder = UdpForwarder(
            protect = { protect(it) },
            writeToTun = ::writeRaw,
        )
        tcpForwarder = TcpForwarder(
            protect = { protect(it) },
            writeToTun = ::writeRaw,
        )
    }

    private fun readLoop(descriptor: ParcelFileDescriptor) {
        val input = FileInputStream(descriptor.fileDescriptor)
        val buffer = ByteArray(MTU + 80)
        while (running) {
            val n = try {
                input.read(buffer)
            } catch (t: Throwable) {
                if (running) Log.w(TAG, "TUN read error: ${t.message}")
                break
            }
            if (n <= 0) continue
            val packet = buffer.copyOf(n)
            if (fullMode) handleFull(packet, n) else handleDnsOnly(packet, n)
        }
    }

    /* --------------------------- DNS-only path --------------------------- */

    private fun handleDnsOnly(packet: ByteArray, length: Int) {
        val udp = Ip.parseUdp4(packet, length) ?: return
        if (udp.destPort != 53) return // only DNS is routed here
        handleDns(udp)
    }

    /** Filter + log + forward a single DNS query. Shared by both capture modes. */
    private fun handleDns(udp: Ip.Udp4) {
        val question = Dns.parseQuestion(udp.payload)
        val domain = question?.name ?: return
        val uid = resolveUid(udp.sourceIp, udp.sourcePort, udp.destIp, udp.destPort, OsConstants.IPPROTO_UDP)
        val identity = appResolver.resolve(uid)
        val pkg = identity.packageName

        // Per-app full block: sinkhole every lookup this app makes.
        if (pkg != null && settings.isAppBlocked(pkg)) {
            writeResponse(udp, Dns.buildNxDomain(udp.payload))
            logEvent(EventKind.DNS_BLOCKED, domain, uid, pkg, identity.label, null, 0, "UDP", true, EventCategory.APP_BLOCKED)
            return
        }

        val bypassed = pkg != null && settings.isAppBypassed(pkg)
        val blocked = !bypassed &&
            blocklistManager.isBlockingEnabled() &&
            blocklistManager.current().isBlocked(domain)

        if (blocked) {
            writeResponse(udp, Dns.buildNxDomain(udp.payload))
            logEvent(EventKind.DNS_BLOCKED, domain, uid, pkg, identity.label, null, 0, "UDP", true, EventCategory.TRACKER)
            return
        }

        // Allowed: forward to a real resolver on a worker thread and relay the answer.
        forwarders.execute {
            val answer = forwardUpstream(udp.payload)
            if (answer != null) writeResponse(udp, answer)
            logEvent(
                EventKind.DNS_ALLOWED, domain, uid, identity.packageName, identity.label,
                answer?.let { Dns.firstAnswerIpv4(it) }, 0, "UDP", false, EventCategory.NORMAL,
            )
        }
    }

    /* --------------------------- Full-capture path --------------------------- */

    private fun handleFull(packet: ByteArray, length: Int) {
        val parsed = Packet.parse(packet, length) ?: return

        // DNS is still filtered and logged via the DNS engine, in either mode.
        if (parsed.isUdp && parsed.destPort == 53) {
            Ip.parseUdp4(packet, length)?.let { handleDns(it) }
            return
        }

        val uid = resolveUid(
            parsed.sourceIp, parsed.sourcePort, parsed.destIp, parsed.destPort,
            if (parsed.isTcp) OsConstants.IPPROTO_TCP else OsConstants.IPPROTO_UDP,
        )
        val identity = appResolver.resolve(uid)
        val pkg = identity.packageName

        // Log the connection once (deduped) and raise scan alerts.
        flowTracker?.observe(uid, parsed, System.currentTimeMillis())?.let { flow ->
            logEvent(
                kind = if (parsed.isTcp) EventKind.TCP_CONNECT else EventKind.UDP_FLOW,
                domain = null, uid = uid, pkg = pkg, label = identity.label,
                remote = flow.remoteIp, remotePort = flow.remotePort,
                protocol = Packet.protocolName(parsed.protocol),
                blocked = false, category = EventCategory.CONNECTION,
            )
            flow.scanAlert?.let { alert ->
                logEvent(
                    kind = EventKind.PORT_SCAN,
                    domain = "${alert.distinctPorts} ports in ${alert.windowMs / 1000}s",
                    uid = uid, pkg = pkg, label = identity.label,
                    remote = null, remotePort = 0, protocol = "-",
                    blocked = false, category = EventCategory.SCAN,
                )
            }
        }

        // Per-app full block: refuse the connection instead of relaying it.
        if (pkg != null && settings.isAppBlocked(pkg)) {
            if (parsed.isTcp) L4.parseTcp4(packet, length)?.let { rejectTcp(it) }
            return
        }

        when {
            parsed.isTcp -> L4.parseTcp4(packet, length)?.let { tcpForwarder?.handle(it) }
            parsed.isUdp -> {
                val payload = packet.copyOfRange(parsed.payloadOffset, parsed.payloadOffset + parsed.payloadLength)
                udpForwarder?.forward(parsed.sourceIp, parsed.sourcePort, parsed.destIp, parsed.destPort, payload)
            }
            // ICMP and other protocols are logged above but not relayed in this build.
        }
    }

    /** Send a RST back to the app for a blocked TCP SYN so it fails fast. */
    private fun rejectTcp(seg: L4.Tcp4) {
        if (!seg.syn) return
        val rst = L4.buildTcp4(
            sourceIp = seg.destIp, destIp = seg.sourceIp,
            sourcePort = seg.destPort, destPort = seg.sourcePort,
            seq = 0, ack = (seg.seq + 1) and 0xFFFFFFFFL,
            flags = L4.RST or L4.ACK, window = 0,
        )
        writeRaw(rst)
    }

    /* --------------------------- Shared helpers --------------------------- */

    private fun resolveUid(srcIp: ByteArray, srcPort: Int, dstIp: ByteArray, dstPort: Int, proto: Int): Int {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return -1
        return runCatching {
            val local = InetSocketAddress(InetAddress.getByAddress(srcIp), srcPort)
            val remote = InetSocketAddress(InetAddress.getByAddress(dstIp), dstPort)
            connectivity.getConnectionOwnerUid(proto, local, remote)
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
     * read back the wire response.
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
        writeRaw(
            Ip.buildUdp4(
                sourceIp = query.destIp,
                destIp = query.sourceIp,
                sourcePort = 53,
                destPort = query.sourcePort,
                payload = dnsResponse,
            ),
        )
    }

    /** Write a fully-formed IP packet into the TUN. Serialised across all writers. */
    private fun writeRaw(packet: ByteArray) {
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
        remotePort: Int,
        protocol: String,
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
            remotePort = remotePort,
            protocol = protocol,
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
        runCatching { udpForwarder?.shutdown() }
        runCatching { tcpForwarder?.shutdown() }
        udpForwarder = null
        tcpForwarder = null
        flowTracker = null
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
        private const val MTU = 1500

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
