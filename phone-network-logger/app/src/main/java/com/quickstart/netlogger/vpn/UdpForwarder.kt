package com.quickstart.netlogger.vpn

import android.util.Log
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Userspace UDP relay for full-capture mode.
 *
 * When all IPv4 traffic is routed into the TUN, non-DNS UDP datagrams arrive here. For
 * each app→server flow we open one real, `protect()`-ed [DatagramSocket] (so its own
 * packets bypass the TUN and actually reach the network), send the payload, and spin a
 * reader that wraps every reply back into an IPv4/UDP packet addressed to the app and
 * writes it into the TUN. Idle sessions self-close on the socket read timeout.
 *
 * The pure wire-format work lives in [L4] (unit-tested); this class is the Android I/O
 * shell around it and is exercised on a device.
 */
class UdpForwarder(
    private val protect: (DatagramSocket) -> Boolean,
    private val writeToTun: (ByteArray) -> Unit,
    private val onFlow: (dstIp: ByteArray, dstPort: Int, bytes: Int) -> Unit = { _, _, _ -> },
    private val idleTimeoutMs: Int = 30_000,
) {
    private data class Key(val srcPort: Int, val dstIp: String, val dstPort: Int)

    private inner class Session(
        val socket: DatagramSocket,
        val srcIp: ByteArray,
        val srcPort: Int,
        val dstIp: ByteArray,
        val dstPort: Int,
    )

    private val sessions = ConcurrentHashMap<Key, Session>()
    private val readers = Executors.newCachedThreadPool()
    @Volatile private var closed = false

    fun forward(srcIp: ByteArray, srcPort: Int, dstIp: ByteArray, dstPort: Int, payload: ByteArray) {
        if (closed) return
        val key = Key(srcPort, Packet.ipString(dstIp), dstPort)
        val session = sessions.getOrPut(key) { openSession(key, srcIp, srcPort, dstIp, dstPort) }
        runCatching {
            val target = InetAddress.getByAddress(dstIp)
            session.socket.send(DatagramPacket(payload, payload.size, target, dstPort))
            onFlow(dstIp, dstPort, payload.size)
        }.onFailure { close(key) }
    }

    private fun openSession(
        key: Key,
        srcIp: ByteArray,
        srcPort: Int,
        dstIp: ByteArray,
        dstPort: Int,
    ): Session {
        val socket = DatagramSocket()
        protect(socket)
        socket.soTimeout = idleTimeoutMs
        val session = Session(socket, srcIp, srcPort, dstIp, dstPort)
        readers.execute { readLoop(key, session) }
        return session
    }

    private fun readLoop(key: Key, session: Session) {
        val buffer = ByteArray(65535)
        while (!closed) {
            val reply = DatagramPacket(buffer, buffer.size)
            val received = try {
                session.socket.receive(reply)
                reply.length
            } catch (t: Throwable) {
                break // timeout or socket closed → end the session
            }
            val data = buffer.copyOf(received)
            val packet = L4.buildUdp4(
                sourceIp = session.dstIp,
                destIp = session.srcIp,
                sourcePort = session.dstPort,
                destPort = session.srcPort,
                payload = data,
            )
            runCatching { writeToTun(packet) }
        }
        close(key)
    }

    private fun close(key: Key) {
        sessions.remove(key)?.let { runCatching { it.socket.close() } }
    }

    fun shutdown() {
        closed = true
        sessions.keys.toList().forEach { close(it) }
        readers.shutdownNow()
        Log.i("UdpForwarder", "shut down")
    }
}
