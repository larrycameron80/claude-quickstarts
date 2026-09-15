package com.quickstart.netlogger.vpn

/**
 * A minimal L3/L4 packet inspector for the full-capture engine.
 *
 * Where [Ip] is the tight IPv4/UDP path the DNS engine uses to build and rewrite
 * datagrams, this parser is read-only and broader: it recognises IPv4 **and** IPv6 and
 * pulls the transport 5-tuple (protocol, addresses, ports) plus TCP flags out of any
 * packet read from the TUN. That is all the full-capture layer needs to log every
 * connection an app opens and to feed the port-scan heuristic — it never rewrites a
 * packet, so it deliberately ignores checksums and options.
 *
 * Pure Kotlin (no Android types) so it is exercised directly by JVM unit tests.
 */
object Packet {
    const val PROTO_TCP = 6
    const val PROTO_UDP = 17
    const val PROTO_ICMP = 1
    const val PROTO_ICMPV6 = 58

    // IPv6 extension headers we transparently skip to reach the transport header.
    private val IPV6_EXTENSION_HEADERS = setOf(0, 43, 44, 51, 60, 135, 139, 140)

    // TCP flag bits (low byte of the 13th/14th TCP header bytes).
    private const val FIN = 0x01
    private const val SYN = 0x02
    private const val RST = 0x04
    private const val PSH = 0x08
    private const val ACK = 0x10
    private const val URG = 0x20

    class Parsed(
        val ipVersion: Int,
        val protocol: Int,
        val sourceIp: ByteArray,
        val destIp: ByteArray,
        val sourcePort: Int,
        val destPort: Int,
        val payloadOffset: Int,
        val payloadLength: Int,
        val tcpFlags: Int,
    ) {
        val isTcp: Boolean get() = protocol == PROTO_TCP
        val isUdp: Boolean get() = protocol == PROTO_UDP

        val fin: Boolean get() = tcpFlags and FIN != 0
        val syn: Boolean get() = tcpFlags and SYN != 0
        val rst: Boolean get() = tcpFlags and RST != 0
        val psh: Boolean get() = tcpFlags and PSH != 0
        val ack: Boolean get() = tcpFlags and ACK != 0
        val urg: Boolean get() = tcpFlags and URG != 0

        /** A bare SYN (no ACK) is the first packet of a new outbound TCP connection. */
        val isTcpSyn: Boolean get() = isTcp && syn && !ack

        /** FIN or RST — the flags that tear a TCP connection down. */
        val isTcpTeardown: Boolean get() = isTcp && (fin || rst)
    }

    /** Returns null if the packet is not a parseable IPv4/IPv6 TCP or UDP datagram. */
    fun parse(packet: ByteArray, length: Int): Parsed? {
        if (length < 1) return null
        return when ((packet[0].toInt() ushr 4) and 0xF) {
            4 -> parseV4(packet, length)
            6 -> parseV6(packet, length)
            else -> null
        }
    }

    private fun parseV4(packet: ByteArray, length: Int): Parsed? {
        if (length < 20) return null
        val ihl = (packet[0].toInt() and 0xF) * 4
        if (ihl < 20 || ihl > length) return null
        val protocol = packet[9].toInt() and 0xFF
        val srcIp = packet.copyOfRange(12, 16)
        val dstIp = packet.copyOfRange(16, 20)
        // Fragmented packets after the first carry no usable transport header.
        val fragmentOffset = (readU16(packet, 6) and 0x1FFF)
        if (fragmentOffset != 0) return null
        return withTransport(packet, length, 4, protocol, srcIp, dstIp, ihl)
    }

    private fun parseV6(packet: ByteArray, length: Int): Parsed? {
        if (length < 40) return null
        val srcIp = packet.copyOfRange(8, 24)
        val dstIp = packet.copyOfRange(24, 40)
        var nextHeader = packet[6].toInt() and 0xFF
        var offset = 40
        // Walk the extension-header chain until we hit a transport header (bounded).
        var guard = 0
        while (nextHeader in IPV6_EXTENSION_HEADERS && guard++ < 8) {
            if (offset + 2 > length) return null
            val extLen = if (nextHeader == 44) 8 else (packet[offset + 1].toInt() and 0xFF) * 8 + 8
            nextHeader = packet[offset].toInt() and 0xFF
            offset += extLen
            if (offset > length) return null
        }
        return withTransport(packet, length, 6, nextHeader, srcIp, dstIp, offset)
    }

    private fun withTransport(
        packet: ByteArray,
        length: Int,
        ipVersion: Int,
        protocol: Int,
        srcIp: ByteArray,
        dstIp: ByteArray,
        transportStart: Int,
    ): Parsed? {
        var srcPort = 0
        var dstPort = 0
        var flags = 0
        var payloadOffset = transportStart
        when (protocol) {
            PROTO_TCP -> {
                if (transportStart + 20 > length) return null
                srcPort = readU16(packet, transportStart)
                dstPort = readU16(packet, transportStart + 2)
                val dataOffset = ((packet[transportStart + 12].toInt() and 0xF0) ushr 4) * 4
                if (dataOffset < 20) return null
                flags = packet[transportStart + 13].toInt() and 0xFF
                payloadOffset = transportStart + dataOffset
            }
            PROTO_UDP -> {
                if (transportStart + 8 > length) return null
                srcPort = readU16(packet, transportStart)
                dstPort = readU16(packet, transportStart + 2)
                payloadOffset = transportStart + 8
            }
            // ICMP and friends have no ports; still reported as a flow (port 0).
            PROTO_ICMP, PROTO_ICMPV6 -> payloadOffset = transportStart
            else -> return null
        }
        val payloadLength = (length - payloadOffset).coerceAtLeast(0)
        return Parsed(ipVersion, protocol, srcIp, dstIp, srcPort, dstPort, payloadOffset, payloadLength, flags)
    }

    /** Format an address for logging: dotted-quad for 4 bytes, colon-hex for 16. */
    fun ipString(ip: ByteArray): String = when (ip.size) {
        4 -> "${ip[0].toInt() and 0xFF}.${ip[1].toInt() and 0xFF}." +
            "${ip[2].toInt() and 0xFF}.${ip[3].toInt() and 0xFF}"
        16 -> (0 until 8).joinToString(":") {
            Integer.toHexString(readU16(ip, it * 2))
        }
        else -> ip.joinToString(".") { (it.toInt() and 0xFF).toString() }
    }

    fun protocolName(protocol: Int): String = when (protocol) {
        PROTO_TCP -> "TCP"
        PROTO_UDP -> "UDP"
        PROTO_ICMP -> "ICMP"
        PROTO_ICMPV6 -> "ICMPv6"
        else -> "IP($protocol)"
    }

    private fun readU16(b: ByteArray, off: Int): Int =
        ((b[off].toInt() and 0xFF) shl 8) or (b[off + 1].toInt() and 0xFF)
}
