package com.quickstart.netlogger.vpn

import android.util.Log
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * A pragmatic userspace TCP relay for full-capture mode ("tun2socks"-style).
 *
 * A VpnService that routes all traffic into the TUN must terminate every TCP connection
 * itself and relay the bytes over a real, `protect()`-ed socket, or the phone loses
 * connectivity. This class does exactly that for IPv4:
 *
 *   app  ──SYN──►  [TcpConnection]  ──connect()──►  real server
 *        ◄─SYNACK─                  ◄──bytes───────
 *
 * For each connection we pick our own initial sequence number, complete the handshake
 * back to the app, and shuttle bytes both ways, tracking sequence/ack numbers. It favours
 * clarity over the last drop of throughput (one reader thread per connection) — this is a
 * quickstart scaffold, not a production stack.
 *
 * The wire encoding/decoding is [L4] (unit-tested); the state machine here needs a device
 * to validate end-to-end, matching how the rest of the VpnService layer is verified.
 */
class TcpForwarder(
    private val protect: (Socket) -> Boolean,
    private val writeToTun: (ByteArray) -> Unit,
    private val connectTimeoutMs: Int = 10_000,
) {
    private val connections = ConcurrentHashMap<Key, TcpConnection>()
    private val workers = Executors.newCachedThreadPool()
    @Volatile private var closed = false

    private data class Key(val srcPort: Int, val dstIp: String, val dstPort: Int)

    fun handle(seg: L4.Tcp4) {
        if (closed) return
        val key = Key(seg.sourcePort, Packet.ipString(seg.destIp), seg.destPort)
        if (seg.syn && !seg.ackFlag) {
            // New outbound connection. Replace any stale entry on the same tuple.
            connections.remove(key)?.close()
            val conn = TcpConnection(seg, ::writeSegment, ::protectSocket) { remove(key) }
            connections[key] = conn
            workers.execute { conn.begin(connectTimeoutMs) }
            return
        }
        val conn = connections[key]
        if (conn == null) {
            // Unknown connection: politely reset so the app's stack gives up quickly.
            if (!seg.rst) writeSegment(rstFor(seg))
            return
        }
        conn.onSegment(seg)
    }

    private fun protectSocket(socket: Socket): Boolean = protect(socket)

    private fun writeSegment(packet: ByteArray) {
        runCatching { writeToTun(packet) }
    }

    private fun remove(key: Key) {
        connections.remove(key)
    }

    /** A bare RST addressed back to the app for a segment we have no state for. */
    private fun rstFor(seg: L4.Tcp4): ByteArray = L4.buildTcp4(
        sourceIp = seg.destIp, destIp = seg.sourceIp,
        sourcePort = seg.destPort, destPort = seg.sourcePort,
        seq = seg.ack, ack = 0, flags = L4.RST, window = 0,
    )

    fun shutdown() {
        closed = true
        connections.values.toList().forEach { it.close() }
        connections.clear()
        workers.shutdownNow()
        Log.i("TcpForwarder", "shut down")
    }
}

/**
 * One relayed TCP connection. Not thread-safe by field; segment handling and the socket
 * reader are serialised through [lock].
 */
private class TcpConnection(
    syn: L4.Tcp4,
    private val writeSegment: (ByteArray) -> Unit,
    private val protect: (Socket) -> Boolean,
    private val onClosed: () -> Unit,
) {
    private val appIp = syn.sourceIp
    private val appPort = syn.sourcePort
    private val serverIp = syn.destIp
    private val serverPort = syn.destPort

    private val lock = Any()
    private var socket: Socket? = null
    private var readerStarted = false
    @Volatile private var done = false

    // Sequence-number bookkeeping (mod 2^32).
    private var sendNext = 1L                    // our next seq to the app (ISN = 0)
    private var rcvNext = mask(syn.seq + 1)      // next seq we expect from the app
    private var finSent = false

    fun begin(connectTimeoutMs: Int) {
        val s = Socket()
        val ok = runCatching {
            protect(s)
            s.tcpNoDelay = true
            s.connect(InetSocketAddress(java.net.InetAddress.getByAddress(serverIp), serverPort), connectTimeoutMs)
            true
        }.getOrDefault(false)
        if (!ok) {
            // Connection refused/unreachable → RST the app so it fails fast.
            writeSegment(segment(flags = L4.RST or L4.ACK))
            teardown(s)
            return
        }
        synchronized(lock) {
            socket = s
            // Complete the handshake back to the app: SYN-ACK with our ISN (0).
            writeSegment(segment(seq = 0, flags = L4.SYN or L4.ACK))
            sendNext = 1
        }
        startReader(s)
    }

    fun onSegment(seg: L4.Tcp4) {
        synchronized(lock) {
            if (done) return
            val s = socket ?: return
            if (seg.rst) {
                teardown(s)
                return
            }
            // Application payload: deliver in-order bytes to the real socket.
            if (seg.payload.isNotEmpty()) {
                if (seg.seq == rcvNext) {
                    val written = runCatching {
                        s.getOutputStream().write(seg.payload)
                        s.getOutputStream().flush()
                        true
                    }.getOrDefault(false)
                    if (!written) { teardown(s); return }
                    rcvNext = mask(rcvNext + seg.payload.size)
                }
                // ACK whatever we've cumulatively received (also re-ACKs a retransmit).
                writeSegment(segment(flags = L4.ACK))
            }
            // Application half-close.
            if (seg.fin) {
                rcvNext = mask(rcvNext + 1) // FIN consumes one sequence number
                writeSegment(segment(flags = L4.ACK))
                runCatching { s.shutdownOutput() }
                if (finSent) teardown(s)
            }
        }
    }

    private fun startReader(s: Socket) {
        if (readerStarted) return
        readerStarted = true
        Thread({
            val buffer = ByteArray(MSS)
            val input = runCatching { s.getInputStream() }.getOrNull() ?: return@Thread teardown(s)
            while (true) {
                val n = try {
                    input.read(buffer)
                } catch (t: Throwable) {
                    -1
                }
                if (n < 0) break
                if (n == 0) continue
                synchronized(lock) {
                    if (done) return@synchronized
                    val chunk = buffer.copyOf(n)
                    writeSegment(segment(flags = L4.PSH or L4.ACK, payload = chunk))
                    sendNext = mask(sendNext + n)
                }
            }
            // Server closed: send our FIN to the app.
            synchronized(lock) {
                if (!done && !finSent) {
                    writeSegment(segment(flags = L4.FIN or L4.ACK))
                    sendNext = mask(sendNext + 1)
                    finSent = true
                }
            }
        }, "netlogger-tcp-$appPort").start()
    }

    private fun segment(
        seq: Long = sendNext,
        flags: Int,
        payload: ByteArray = ByteArray(0),
    ): ByteArray = L4.buildTcp4(
        sourceIp = serverIp, destIp = appIp,
        sourcePort = serverPort, destPort = appPort,
        seq = seq, ack = rcvNext, flags = flags, window = WINDOW, payload = payload,
    )

    fun close() = synchronized(lock) { teardown(socket) }

    private fun teardown(s: Socket?) {
        if (done) return
        done = true
        runCatching { s?.close() }
        onClosed()
    }

    private companion object {
        const val MSS = 1460       // keep segments within a typical MTU
        const val WINDOW = 65535
        fun mask(v: Long): Long = v and 0xFFFFFFFFL
    }
}
