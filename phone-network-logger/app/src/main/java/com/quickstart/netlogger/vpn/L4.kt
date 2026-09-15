package com.quickstart.netlogger.vpn

/**
 * Pure IPv4 + TCP/UDP segment codec used by the full-capture forwarder.
 *
 * [Ip] already builds IPv4/UDP for the DNS reply path; this adds the TCP side (build +
 * parse of sequence/ack/flags) that a userspace TCP relay needs, plus a UDP builder that
 * mirrors [Ip.buildUdp4] so the forwarder has one place for both transports. Everything
 * here is deterministic and free of Android types, so the wire format and checksums are
 * verified by JVM unit tests; only the stateful relays that call it need a device.
 */
object L4 {
    const val PROTO_TCP = 6
    const val PROTO_UDP = 17

    const val FIN = 0x01
    const val SYN = 0x02
    const val RST = 0x04
    const val PSH = 0x08
    const val ACK = 0x10

    class Tcp4(
        val sourceIp: ByteArray,
        val destIp: ByteArray,
        val sourcePort: Int,
        val destPort: Int,
        val seq: Long,
        val ack: Long,
        val flags: Int,
        val window: Int,
        val payload: ByteArray,
    ) {
        val syn: Boolean get() = flags and SYN != 0
        val fin: Boolean get() = flags and FIN != 0
        val rst: Boolean get() = flags and RST != 0
        val ackFlag: Boolean get() = flags and ACK != 0
    }

    /** Parse an IPv4/TCP datagram read from the TUN. Null if it isn't well-formed TCP/IPv4. */
    fun parseTcp4(packet: ByteArray, length: Int): Tcp4? {
        if (length < 20) return null
        if ((packet[0].toInt() ushr 4) and 0xF != 4) return null
        val ihl = (packet[0].toInt() and 0xF) * 4
        if (ihl < 20 || ihl + 20 > length) return null
        if ((packet[9].toInt() and 0xFF) != PROTO_TCP) return null

        val srcIp = packet.copyOfRange(12, 16)
        val dstIp = packet.copyOfRange(16, 20)
        val srcPort = readU16(packet, ihl)
        val dstPort = readU16(packet, ihl + 2)
        val seq = readU32(packet, ihl + 4)
        val ack = readU32(packet, ihl + 8)
        val dataOffset = ((packet[ihl + 12].toInt() and 0xF0) ushr 4) * 4
        if (dataOffset < 20 || ihl + dataOffset > length) return null
        val flags = packet[ihl + 13].toInt() and 0xFF
        val window = readU16(packet, ihl + 14)
        val payloadStart = ihl + dataOffset
        val payload = packet.copyOfRange(payloadStart, length)
        return Tcp4(srcIp, dstIp, srcPort, dstPort, seq, ack, flags, window, payload)
    }

    /** Build an IPv4/TCP segment with correct IP and TCP checksums. */
    fun buildTcp4(
        sourceIp: ByteArray,
        destIp: ByteArray,
        sourcePort: Int,
        destPort: Int,
        seq: Long,
        ack: Long,
        flags: Int,
        window: Int,
        payload: ByteArray = ByteArray(0),
    ): ByteArray {
        val tcpLen = 20 + payload.size
        val totalLen = 20 + tcpLen
        val out = ByteArray(totalLen)

        // IPv4 header
        out[0] = 0x45
        writeU16(out, 2, totalLen)
        writeU16(out, 6, 0x4000) // don't fragment
        out[8] = 64
        out[9] = PROTO_TCP.toByte()
        System.arraycopy(sourceIp, 0, out, 12, 4)
        System.arraycopy(destIp, 0, out, 16, 4)
        writeU16(out, 10, checksum(out, 0, 20))

        // TCP header
        val t = 20
        writeU16(out, t, sourcePort)
        writeU16(out, t + 2, destPort)
        writeU32(out, t + 4, seq)
        writeU32(out, t + 8, ack)
        out[t + 12] = 0x50 // data offset = 5 words, no options
        out[t + 13] = flags.toByte()
        writeU16(out, t + 14, window)
        System.arraycopy(payload, 0, out, t + 20, payload.size)
        writeU16(out, t + 16, transportChecksum(sourceIp, destIp, PROTO_TCP, out, t, tcpLen))
        return out
    }

    /** Build an IPv4/UDP datagram (used for the UDP forwarder's return path). */
    fun buildUdp4(
        sourceIp: ByteArray,
        destIp: ByteArray,
        sourcePort: Int,
        destPort: Int,
        payload: ByteArray,
    ): ByteArray = Ip.buildUdp4(sourceIp, destIp, sourcePort, destPort, payload)

    private fun readU16(b: ByteArray, off: Int): Int =
        ((b[off].toInt() and 0xFF) shl 8) or (b[off + 1].toInt() and 0xFF)

    private fun readU32(b: ByteArray, off: Int): Long =
        ((b[off].toLong() and 0xFF) shl 24) or ((b[off + 1].toLong() and 0xFF) shl 16) or
            ((b[off + 2].toLong() and 0xFF) shl 8) or (b[off + 3].toLong() and 0xFF)

    private fun writeU16(b: ByteArray, off: Int, value: Int) {
        b[off] = ((value ushr 8) and 0xFF).toByte()
        b[off + 1] = (value and 0xFF).toByte()
    }

    private fun writeU32(b: ByteArray, off: Int, value: Long) {
        b[off] = ((value ushr 24) and 0xFF).toByte()
        b[off + 1] = ((value ushr 16) and 0xFF).toByte()
        b[off + 2] = ((value ushr 8) and 0xFF).toByte()
        b[off + 3] = (value and 0xFF).toByte()
    }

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

    /** TCP/UDP checksum over the pseudo-header + transport segment. */
    private fun transportChecksum(
        srcIp: ByteArray,
        dstIp: ByteArray,
        protocol: Int,
        packet: ByteArray,
        offset: Int,
        segLen: Int,
    ): Int {
        var sum = 0L
        sum += ((srcIp[0].toInt() and 0xFF) shl 8) or (srcIp[1].toInt() and 0xFF)
        sum += ((srcIp[2].toInt() and 0xFF) shl 8) or (srcIp[3].toInt() and 0xFF)
        sum += ((dstIp[0].toInt() and 0xFF) shl 8) or (dstIp[1].toInt() and 0xFF)
        sum += ((dstIp[2].toInt() and 0xFF) shl 8) or (dstIp[3].toInt() and 0xFF)
        sum += protocol.toLong()
        sum += segLen.toLong()
        var i = offset
        val end = offset + segLen
        while (i + 1 < end) {
            sum += ((packet[i].toInt() and 0xFF) shl 8) or (packet[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < end) sum += (packet[i].toInt() and 0xFF) shl 8
        while (sum shr 16 != 0L) sum = (sum and 0xFFFF) + (sum shr 16)
        val result = (sum.inv() and 0xFFFF).toInt()
        return if (result == 0) 0xFFFF else result
    }

    /** Verify a full IPv4/TCP packet's checksums (used by tests). Returns true if valid. */
    fun verifyChecksums(packet: ByteArray, length: Int): Boolean {
        if (length < 40) return false
        val ihl = (packet[0].toInt() and 0xF) * 4
        if (checksum(packet, 0, ihl) != 0) return false
        val srcIp = packet.copyOfRange(12, 16)
        val dstIp = packet.copyOfRange(16, 20)
        val protocol = packet[9].toInt() and 0xFF
        // Recompute the transport checksum with the stored value included: a correct
        // segment sums to zero.
        var sum = 0L
        sum += ((srcIp[0].toInt() and 0xFF) shl 8) or (srcIp[1].toInt() and 0xFF)
        sum += ((srcIp[2].toInt() and 0xFF) shl 8) or (srcIp[3].toInt() and 0xFF)
        sum += ((dstIp[0].toInt() and 0xFF) shl 8) or (dstIp[1].toInt() and 0xFF)
        sum += ((dstIp[2].toInt() and 0xFF) shl 8) or (dstIp[3].toInt() and 0xFF)
        sum += protocol.toLong()
        val segLen = length - ihl
        sum += segLen.toLong()
        var i = ihl
        while (i + 1 < length) {
            sum += ((packet[i].toInt() and 0xFF) shl 8) or (packet[i + 1].toInt() and 0xFF)
            i += 2
        }
        if (i < length) sum += (packet[i].toInt() and 0xFF) shl 8
        while (sum shr 16 != 0L) sum = (sum and 0xFFFF) + (sum shr 16)
        return (sum.inv() and 0xFFFF).toInt() == 0
    }
}
