package com.quickstart.netlogger

import com.quickstart.netlogger.vpn.Ip
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class IpTest {

    @Test
    fun buildAndParseRoundTrip() {
        val src = byteArrayOf(10, 111, 222.toByte(), 2)
        val dst = byteArrayOf(10, 111, 222.toByte(), 3)
        val payload = byteArrayOf(1, 2, 3, 4, 5)

        val packet = Ip.buildUdp4(src, dst, 53, 40000, payload)
        val parsed = Ip.parseUdp4(packet, packet.size)!!

        assertArrayEquals(src, parsed.sourceIp)
        assertArrayEquals(dst, parsed.destIp)
        assertEquals(53, parsed.sourcePort)
        assertEquals(40000, parsed.destPort)
        assertArrayEquals(payload, parsed.payload)
    }

    @Test
    fun ipHeaderChecksumValidates() {
        val packet = Ip.buildUdp4(
            byteArrayOf(1, 1, 1, 1),
            byteArrayOf(2, 2, 2, 2),
            53,
            1234,
            byteArrayOf(9, 9),
        )
        // Recomputing the one's-complement sum over a valid IPv4 header yields 0xFFFF.
        var sum = 0
        var i = 0
        while (i < 20) {
            sum += ((packet[i].toInt() and 0xFF) shl 8) or (packet[i + 1].toInt() and 0xFF)
            i += 2
        }
        while (sum shr 16 != 0) sum = (sum and 0xFFFF) + (sum shr 16)
        assertEquals(0xFFFF, sum)
    }

    @Test
    fun rejectsNonUdpPacket() {
        val tcpish = ByteArray(28)
        tcpish[0] = 0x45 // IPv4, IHL 5
        tcpish[9] = 6 // TCP
        assertEquals(null, Ip.parseUdp4(tcpish, tcpish.size))
    }
}
