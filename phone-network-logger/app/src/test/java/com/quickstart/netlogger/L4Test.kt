package com.quickstart.netlogger

import com.quickstart.netlogger.vpn.L4
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class L4Test {

    private val src = byteArrayOf(10, 0, 0, 2)
    private val dst = byteArrayOf(93.toByte(), 184.toByte(), 216.toByte(), 34)

    @Test fun buildThenParseRoundTripsTcpFields() {
        val payload = "GET / HTTP/1.1\r\n".toByteArray()
        val pkt = L4.buildTcp4(
            sourceIp = src, destIp = dst,
            sourcePort = 40001, destPort = 443,
            seq = 0x11223344L, ack = 0xAABBCCDDL,
            flags = L4.SYN or L4.ACK, window = 65535, payload = payload,
        )
        val parsed = L4.parseTcp4(pkt, pkt.size)!!
        assertEquals(40001, parsed.sourcePort)
        assertEquals(443, parsed.destPort)
        assertEquals(0x11223344L, parsed.seq)
        assertEquals(0xAABBCCDDL, parsed.ack)
        assertTrue(parsed.syn)
        assertTrue(parsed.ackFlag)
        assertEquals(65535, parsed.window)
        assertArrayEquals(payload, parsed.payload)
        assertArrayEquals(dst, parsed.destIp)
    }

    @Test fun builtTcpPacketHasValidChecksums() {
        val pkt = L4.buildTcp4(src, dst, 12345, 80, seq = 1000, ack = 0, flags = L4.SYN, window = 8192)
        assertTrue("IP + TCP checksums must verify", L4.verifyChecksums(pkt, pkt.size))
    }

    @Test fun checksumsValidWithPayload() {
        val pkt = L4.buildTcp4(
            src, dst, 1, 2, seq = 5, ack = 9, flags = L4.PSH or L4.ACK, window = 100,
            payload = ByteArray(101) { (it and 0xFF).toByte() }, // odd length exercises the pad path
        )
        assertTrue(L4.verifyChecksums(pkt, pkt.size))
    }

    @Test fun corruptedPacketFailsVerification() {
        val pkt = L4.buildTcp4(src, dst, 1, 2, seq = 5, ack = 9, flags = L4.ACK, window = 100)
        pkt[25] = (pkt[25] + 1).toByte() // flip a byte in the TCP header
        assertTrue(!L4.verifyChecksums(pkt, pkt.size))
    }

    @Test fun udpBuilderMatchesIpHelper() {
        val pkt = L4.buildUdp4(src, dst, 5353, 53, byteArrayOf(1, 2, 3, 4, 5))
        // Parse it back through the DNS-path parser to confirm interoperability.
        val udp = com.quickstart.netlogger.vpn.Ip.parseUdp4(pkt, pkt.size)!!
        assertEquals(5353, udp.sourcePort)
        assertEquals(53, udp.destPort)
        assertArrayEquals(byteArrayOf(1, 2, 3, 4, 5), udp.payload)
    }
}
