package com.quickstart.netlogger

import com.quickstart.netlogger.vpn.Packet
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PacketTest {

    /** Build a 20-byte IPv4 header + the given transport bytes. */
    private fun ipv4(
        protocol: Int,
        src: ByteArray,
        dst: ByteArray,
        transport: ByteArray,
    ): ByteArray {
        val total = 20 + transport.size
        val p = ByteArray(total)
        p[0] = 0x45
        p[2] = ((total ushr 8) and 0xFF).toByte()
        p[3] = (total and 0xFF).toByte()
        p[8] = 64
        p[9] = protocol.toByte()
        System.arraycopy(src, 0, p, 12, 4)
        System.arraycopy(dst, 0, p, 16, 4)
        System.arraycopy(transport, 0, p, 20, transport.size)
        return p
    }

    private fun tcpHeader(srcPort: Int, dstPort: Int, flags: Int): ByteArray {
        val t = ByteArray(20)
        t[0] = ((srcPort ushr 8) and 0xFF).toByte(); t[1] = (srcPort and 0xFF).toByte()
        t[2] = ((dstPort ushr 8) and 0xFF).toByte(); t[3] = (dstPort and 0xFF).toByte()
        t[12] = 0x50 // data offset = 5 words (20 bytes)
        t[13] = flags.toByte()
        return t
    }

    private fun udpHeader(srcPort: Int, dstPort: Int, payload: ByteArray = ByteArray(0)): ByteArray {
        val t = ByteArray(8 + payload.size)
        t[0] = ((srcPort ushr 8) and 0xFF).toByte(); t[1] = (srcPort and 0xFF).toByte()
        t[2] = ((dstPort ushr 8) and 0xFF).toByte(); t[3] = (dstPort and 0xFF).toByte()
        val len = 8 + payload.size
        t[4] = ((len ushr 8) and 0xFF).toByte(); t[5] = (len and 0xFF).toByte()
        System.arraycopy(payload, 0, t, 8, payload.size)
        return t
    }

    private val a = byteArrayOf(10, 0, 0, 2)
    private val b = byteArrayOf(93.toByte(), 184.toByte(), 216.toByte(), 34)

    @Test fun parsesIpv4TcpSyn() {
        val pkt = ipv4(Packet.PROTO_TCP, a, b, tcpHeader(44100, 443, flags = 0x02))
        val parsed = Packet.parse(pkt, pkt.size)!!
        assertEquals(4, parsed.ipVersion)
        assertTrue(parsed.isTcp)
        assertEquals(44100, parsed.sourcePort)
        assertEquals(443, parsed.destPort)
        assertTrue("bare SYN is a new connection", parsed.isTcpSyn)
        assertFalse(parsed.isTcpTeardown)
        assertEquals("93.184.216.34", Packet.ipString(parsed.destIp))
    }

    @Test fun synAckIsNotANewConnection() {
        val pkt = ipv4(Packet.PROTO_TCP, a, b, tcpHeader(1, 2, flags = 0x12)) // SYN+ACK
        val parsed = Packet.parse(pkt, pkt.size)!!
        assertTrue(parsed.syn)
        assertTrue(parsed.ack)
        assertFalse(parsed.isTcpSyn)
    }

    @Test fun finAndRstAreTeardown() {
        val fin = ipv4(Packet.PROTO_TCP, a, b, tcpHeader(1, 2, flags = 0x01))
        val rst = ipv4(Packet.PROTO_TCP, a, b, tcpHeader(1, 2, flags = 0x04))
        assertTrue(Packet.parse(fin, fin.size)!!.isTcpTeardown)
        assertTrue(Packet.parse(rst, rst.size)!!.isTcpTeardown)
    }

    @Test fun parsesIpv4Udp() {
        val pkt = ipv4(Packet.PROTO_UDP, a, b, udpHeader(5000, 53, byteArrayOf(1, 2, 3)))
        val parsed = Packet.parse(pkt, pkt.size)!!
        assertTrue(parsed.isUdp)
        assertEquals(53, parsed.destPort)
        assertEquals(3, parsed.payloadLength)
    }

    @Test fun parsesIpv6Tcp() {
        val t = tcpHeader(1234, 80, flags = 0x02)
        val p = ByteArray(40 + t.size)
        p[0] = 0x60 // version 6
        p[6] = Packet.PROTO_TCP.toByte() // next header
        p[7] = 64 // hop limit
        // dest ends ...::1
        p[39] = 1
        System.arraycopy(t, 0, p, 40, t.size)
        val parsed = Packet.parse(p, p.size)!!
        assertEquals(6, parsed.ipVersion)
        assertTrue(parsed.isTcp)
        assertEquals(80, parsed.destPort)
        assertTrue(Packet.ipString(parsed.destIp).endsWith(":1"))
    }

    @Test fun rejectsTruncatedAndNonIp() {
        assertNull(Packet.parse(ByteArray(0), 0))
        assertNull(Packet.parse(byteArrayOf(0x45, 0, 0), 3)) // too short for IPv4
        // ICMP has no ports but is still a recognised flow (payloadLength >= 0).
        val icmp = ipv4(Packet.PROTO_ICMP, a, b, byteArrayOf(8, 0, 0, 0))
        assertEquals(0, Packet.parse(icmp, icmp.size)!!.destPort)
    }

    @Test fun skipsFragmentedContinuations() {
        val pkt = ipv4(Packet.PROTO_TCP, a, b, tcpHeader(1, 2, flags = 0x10))
        // Set a non-zero fragment offset (bytes 6-7, low 13 bits).
        pkt[6] = 0x00; pkt[7] = 0x05
        assertNull(Packet.parse(pkt, pkt.size))
    }
}
