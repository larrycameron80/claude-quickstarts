package com.quickstart.netlogger

import com.quickstart.netlogger.vpn.FlowTracker
import com.quickstart.netlogger.vpn.Packet
import com.quickstart.netlogger.vpn.ScanDetector
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class FlowTrackerTest {

    private val dst = byteArrayOf(93.toByte(), 184.toByte(), 216.toByte(), 34)

    private fun tcp(port: Int, flags: Int) = Packet.Parsed(
        ipVersion = 4, protocol = Packet.PROTO_TCP,
        sourceIp = byteArrayOf(10, 0, 0, 2), destIp = dst,
        sourcePort = 40000, destPort = port,
        payloadOffset = 40, payloadLength = 0, tcpFlags = flags,
    )

    private fun udp(port: Int) = Packet.Parsed(
        ipVersion = 4, protocol = Packet.PROTO_UDP,
        sourceIp = byteArrayOf(10, 0, 0, 2), destIp = dst,
        sourcePort = 40000, destPort = port,
        payloadOffset = 28, payloadLength = 4, tcpFlags = 0,
    )

    @Test fun tcpSynStartsFlowButDataDoesNot() {
        val t = FlowTracker()
        assertNotNull(t.observe(1000, tcp(443, flags = 0x02), now = 0)) // SYN
        assertNull(t.observe(1000, tcp(443, flags = 0x10), now = 1))    // ACK/data
        assertNull(t.observe(1000, tcp(443, flags = 0x18), now = 2))    // PSH+ACK
    }

    @Test fun udpFlowIsDedupedWithinTtl() {
        val t = FlowTracker(flowTtlMs = 1000)
        assertNotNull(t.observe(1000, udp(53), now = 0))
        assertNull(t.observe(1000, udp(53), now = 500))       // same flow within TTL
        assertNotNull(t.observe(1000, udp(53), now = 2000))   // TTL elapsed → new flow
    }

    @Test fun differentDestinationsAreDistinctFlows() {
        val t = FlowTracker()
        assertNotNull(t.observe(1000, udp(53), now = 0))
        assertNotNull(t.observe(1000, udp(443), now = 0)) // different port → different flow
    }

    @Test fun portScanRaisesAlertOnThreshold() {
        val t = FlowTracker(scanDetector = ScanDetector(windowMs = 10_000, portThreshold = 15))
        var alerted = 0
        for (port in 1..15) {
            val flow = t.observe(1000, udp(port), now = port.toLong())
            if (flow?.scanAlert != null) {
                alerted++
                assertEquals(15, flow.scanAlert!!.distinctPorts)
            }
        }
        assertEquals("exactly one alert once 15 distinct ports are seen", 1, alerted)
    }

    @Test fun repeatedSamePortIsNotAScan() {
        val detector = ScanDetector(windowMs = 10_000, portThreshold = 5)
        repeat(20) { i -> assertNull(detector.record(uid = 42, destPort = 80, now = i.toLong())) }
    }

    @Test fun scanAlertRespectsCooldown() {
        val detector = ScanDetector(windowMs = 100_000, portThreshold = 3, cooldownMs = 1000)
        assertNull(detector.record(1, 1, now = 0))
        assertNull(detector.record(1, 2, now = 1))
        assertNotNull(detector.record(1, 3, now = 2))      // threshold hit → alert
        assertNull(detector.record(1, 4, now = 3))         // still over, but within cooldown
        assertNotNull(detector.record(1, 5, now = 1100))   // cooldown elapsed → alert again
    }

    @Test fun scanWindowSlidesSoOldPortsExpire() {
        val detector = ScanDetector(windowMs = 1000, portThreshold = 3)
        assertNull(detector.record(7, 1, now = 0))
        assertNull(detector.record(7, 2, now = 100))
        // Port 1 and 2 are now outside the 1000ms window; only 3 & 4 remain — no scan.
        assertNull(detector.record(7, 3, now = 1200))
        assertNull(detector.record(7, 4, now = 1300))
    }
}
