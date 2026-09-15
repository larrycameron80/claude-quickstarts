package com.quickstart.netlogger

import com.quickstart.netlogger.blocklist.Blocklist
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BlocklistTest {

    @Test
    fun parsesHostsFormatAndBareDomains() {
        val text = """
            # comment
            0.0.0.0 tracker.example.com
            127.0.0.1 ads.example.net
            bare-domain.org
            localhost
            0.0.0.0 0.0.0.0
        """.trimIndent()

        val domains = Blocklist.parse(text)
        assertTrue("tracker.example.com" in domains)
        assertTrue("ads.example.net" in domains)
        assertTrue("bare-domain.org" in domains)
        assertFalse("localhost" in domains)
        assertEquals(3, domains.size)
    }

    @Test
    fun matchesExactAndSubdomains() {
        val list = Blocklist(setOf("tracker.example.com"))
        assertTrue(list.isBlocked("tracker.example.com"))
        assertTrue(list.isBlocked("metrics.tracker.example.com"))
        assertTrue(list.isBlocked("a.b.tracker.example.com"))
        assertFalse(list.isBlocked("example.com"))
        assertFalse(list.isBlocked("nottracker.example.com"))
        assertFalse(list.isBlocked("tracker.example.com.evil.com"))
    }

    @Test
    fun trailingDotAndCaseAreNormalized() {
        val list = Blocklist(setOf("tracker.example.com"))
        assertTrue(list.isBlocked("Tracker.Example.COM."))
    }

    @Test
    fun emptyListBlocksNothing() {
        assertFalse(Blocklist.EMPTY.isBlocked("anything.com"))
    }
}
