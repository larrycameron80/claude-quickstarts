package com.quickstart.netlogger

import com.quickstart.netlogger.vpn.Dns
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DnsTest {

    /** A minimal DNS query for `example.com` type A. */
    private fun exampleComQuery(): ByteArray {
        val header = byteArrayOf(
            0x12, 0x34, // id
            0x01, 0x00, // flags: RD
            0x00, 0x01, // qdcount = 1
            0x00, 0x00, // ancount
            0x00, 0x00, // nscount
            0x00, 0x00, // arcount
        )
        val question = byteArrayOf(
            7, 'e'.code.toByte(), 'x'.code.toByte(), 'a'.code.toByte(), 'm'.code.toByte(),
            'p'.code.toByte(), 'l'.code.toByte(), 'e'.code.toByte(),
            3, 'c'.code.toByte(), 'o'.code.toByte(), 'm'.code.toByte(),
            0, // end of name
            0x00, 0x01, // qtype A
            0x00, 0x01, // qclass IN
        )
        return header + question
    }

    @Test
    fun parsesQuestionName() {
        val q = Dns.parseQuestion(exampleComQuery())
        assertNotNull(q)
        assertEquals("example.com", q!!.name)
        assertEquals(1, q.qtype)
    }

    @Test
    fun buildsNxDomainResponse() {
        val query = exampleComQuery()
        val response = Dns.buildNxDomain(query)

        // Same transaction id.
        assertEquals(query[0], response[0])
        assertEquals(query[1], response[1])
        // QR bit set.
        assertTrue((response[2].toInt() and 0x80) != 0)
        // RCODE == 3 (NXDOMAIN).
        assertEquals(3, response[3].toInt() and 0x0F)
        // No answer records.
        assertEquals(0, response[6].toInt())
        assertEquals(0, response[7].toInt())
        // Question echoed back.
        assertEquals("example.com", Dns.parseQuestion(response)!!.name)
    }

    @Test
    fun malformedInputReturnsNull() {
        assertEquals(null, Dns.parseQuestion(byteArrayOf(0, 1, 2)))
    }
}
