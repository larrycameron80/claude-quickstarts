package com.quickstart.netlogger.vpn

/**
 * Minimal IPv4 + UDP helpers used by the DNS layer of the capture engine.
 *
 * We only need to (a) parse the UDP payload and endpoints out of an inbound IPv4/UDP
 * datagram read from the TUN, and (b) synthesize an IPv4/UDP datagram to write back.
 * TCP and IPv6 are intentionally out of scope for this DNS-filtering engine — see the
 * README for the full-L3 extension path.
 */
object Ip {
    const val PROTO_UDP = 17

    class Udp4(
        val sourceIp: ByteArray,
        val destIp: ByteArray,
        val sourcePort: Int,
        val destPort: Int,
        val payload: ByteArray,
    )

    /** Returns null if the packet is not a well-formed IPv4/UDP datagram. */
    fun parseUdp4(packet: ByteArray, length: Int): Udp4? {
        if (length < 28) return null
        val version = (packet[0].toInt() ushr 4) and 0xF
        if (version != 4) return null
        val ihl = (packet[0].toInt() and 0xF) * 4
        if (ihl < 20 || ihl > length) return null
        if ((packet[9].toInt() and 0xFF) != PROTO_UDP) return null

        val srcIp = packet.copyOfRange(12, 16)
        val dstIp = packet.copyOfRange(16, 20)

        val udpStart = ihl
        if (udpStart + 8 > length) return null
        val srcPort = readU16(packet, udpStart)
        val dstPort = readU16(packet, udpStart + 2)
        val udpLen = readU16(packet, udpStart + 4)
        val payloadLen = (udpLen - 8).coerceIn(0, length - (udpStart + 8))
        val payload = packet.copyOfRange(udpStart + 8, udpStart + 8 + payloadLen)

        return Udp4(srcIp, dstIp, srcPort, dstPort, payload)
    }

    /**
     * Build an IPv4/UDP datagram. Source/dest are swapped by the caller when replying,
     * i.e. pass the virtual DNS server as [sourceIp]/[sourcePort] and the app as dest.
     */
    fun buildUdp4(
        sourceIp: ByteArray,
        destIp: ByteArray,
        sourcePort: Int,
        destPort: Int,
        payload: ByteArray,
    ): ByteArray {
        val totalLen = 20 + 8 + payload.size
        val out = ByteArray(totalLen)

        // --- IPv4 header ---
        out[0] = 0x45.toByte() // version 4, IHL 5
        out[1] = 0
        writeU16(out, 2, totalLen)
        writeU16(out, 4, 0) // identification
        writeU16(out, 6, 0x4000) // don't fragment
        out[8] = 64 // TTL
        out[9] = PROTO_UDP.toByte()
        writeU16(out, 10, 0) // checksum placeholder
        System.arraycopy(sourceIp, 0, out, 12, 4)
        System.arraycopy(destIp, 0, out, 16, 4)
        writeU16(out, 10, checksum(out, 0, 20))

        // --- UDP header ---
        val udpStart = 20
        writeU16(out, udpStart, sourcePort)
        writeU16(out, udpStart + 2, destPort)
        writeU16(out, udpStart + 4, 8 + payload.size)
        writeU16(out, udpStart + 6, 0) // checksum placeholder
        System.arraycopy(payload, 0, out, udpStart + 8, payload.size)
        val udpCk = udpChecksum(sourceIp, destIp, out, udpStart, 8 + payload.size)
        writeU16(out, udpStart + 6, udpCk)

        return out
    }

    private fun readU16(b: ByteArray, off: Int): Int =
        ((b[off].toInt() and 0xFF) shl 8) or (b[off + 1].toInt() and 0xFF)

    private fun writeU16(b: ByteArray, off: Int, value: Int) {
        b[off] = ((value ushr 8) and 0xFF).toByte()
        b[off + 1] = (value and 0xFF).toByte()
    }

    /** Standard 16-bit one's-complement checksum. */
    private fun checksum(data: ByteArray, offset: Int, length: Int): Int {
        var sum = 0L
        var i = offset
        val end = offset + length
        while (i + 1 < end) {
            sum += ((data[i].toInt() and 0xFF) shl 8) or (data[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) sum += (data[i].toInt() and 0xFF) shl 8
        while (sum shr 16 != 0L) sum = (sum and 0xFFFF) + (sum shr 16)
        return (sum.inv() and 0xFFFF).toInt()
    }

    private fun udpChecksum(srcIp: ByteArray, dstIp: ByteArray, packet: ByteArray, udpOffset: Int, udpLen: Int): Int {
        var sum = 0L
        // Pseudo-header: src(4) + dst(4) + zero(1) + proto(1) + udpLen(2)
        sum += ((srcIp[0].toInt() and 0xFF) shl 8) or (srcIp[1].toInt() and 0xFF)
        sum += ((srcIp[2].toInt() and 0xFF) shl 8) or (srcIp[3].toInt() and 0xFF)
        sum += ((dstIp[0].toInt() and 0xFF) shl 8) or (dstIp[1].toInt() and 0xFF)
        sum += ((dstIp[2].toInt() and 0xFF) shl 8) or (dstIp[3].toInt() and 0xFF)
        sum += PROTO_UDP.toLong()
        sum += udpLen.toLong()

        var i = udpOffset
        val end = udpOffset + udpLen
        while (i + 1 < end) {
            sum += ((packet[i].toInt() and 0xFF) shl 8) or (packet[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) sum += (packet[i].toInt() and 0xFF) shl 8
        while (sum shr 16 != 0L) sum = (sum and 0xFFFF) + (sum shr 16)
        val result = (sum.inv() and 0xFFFF).toInt()
        // A computed UDP checksum of 0 must be transmitted as 0xFFFF.
        return if (result == 0) 0xFFFF else result
    }
}
