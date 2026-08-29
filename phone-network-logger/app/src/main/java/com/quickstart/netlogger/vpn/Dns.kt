package com.quickstart.netlogger.vpn

/** DNS message parsing plus a synthesized NXDOMAIN builder for blocked lookups. */
object Dns {

    data class Question(val name: String, val questionEndOffset: Int, val qtype: Int)

    /** Parse the first question of a DNS message. Returns null on malformed input. */
    fun parseQuestion(msg: ByteArray): Question? {
        if (msg.size < 12) return null
        val qdCount = readU16(msg, 4)
        if (qdCount < 1) return null

        val sb = StringBuilder()
        var pos = 12
        while (pos < msg.size) {
            val len = msg[pos].toInt() and 0xFF
            if (len == 0) {
                pos++
                break
            }
            // Compression pointers are not expected in the question section.
            if (len and 0xC0 != 0) return null
            if (pos + 1 + len > msg.size) return null
            if (sb.isNotEmpty()) sb.append('.')
            sb.append(String(msg, pos + 1, len, Charsets.US_ASCII))
            pos += 1 + len
        }
        if (pos + 4 > msg.size) return null
        val qtype = readU16(msg, pos)
        return Question(sb.toString(), pos + 4, qtype)
    }

    /**
     * Build a response that answers the given query with RCODE=3 (NXDOMAIN): QR=1, RA=1,
     * question echoed, no answer/authority/additional records. This is the sinkhole
     * response for a blocked domain.
     */
    fun buildNxDomain(query: ByteArray): ByteArray {
        val q = parseQuestion(query) ?: return query
        val out = ByteArray(q.questionEndOffset)
        // Header
        out[0] = query[0]; out[1] = query[1] // transaction id
        out[2] = (query[2].toInt() or 0x80).toByte() // QR=1, keep opcode + RD
        out[3] = 0x83.toByte() // RA=1, RCODE=3 (NXDOMAIN)
        writeU16(out, 4, 1) // QDCOUNT = 1
        writeU16(out, 6, 0) // ANCOUNT
        writeU16(out, 8, 0) // NSCOUNT
        writeU16(out, 10, 0) // ARCOUNT
        // Question section, verbatim.
        System.arraycopy(query, 12, out, 12, q.questionEndOffset - 12)
        return out
    }

    /** Best-effort extraction of the first A-record IPv4 address from a response. */
    fun firstAnswerIpv4(msg: ByteArray): String? {
        return runCatching {
            val anCount = readU16(msg, 6)
            if (anCount < 1) return null
            val q = parseQuestion(msg) ?: return null
            var pos = q.questionEndOffset
            repeat(anCount) {
                pos = skipName(msg, pos)
                if (pos + 10 > msg.size) return null
                val type = readU16(msg, pos)
                val rdLength = readU16(msg, pos + 8)
                val rdStart = pos + 10
                if (type == 1 && rdLength == 4 && rdStart + 4 <= msg.size) {
                    return "${msg[rdStart].toInt() and 0xFF}." +
                        "${msg[rdStart + 1].toInt() and 0xFF}." +
                        "${msg[rdStart + 2].toInt() and 0xFF}." +
                        "${msg[rdStart + 3].toInt() and 0xFF}"
                }
                pos = rdStart + rdLength
            }
            null
        }.getOrNull()
    }

    private fun skipName(msg: ByteArray, start: Int): Int {
        var pos = start
        while (pos < msg.size) {
            val len = msg[pos].toInt() and 0xFF
            if (len == 0) return pos + 1
            if (len and 0xC0 == 0xC0) return pos + 2 // compression pointer terminates the name
            pos += 1 + len
        }
        return pos
    }

    private fun readU16(b: ByteArray, off: Int): Int =
        ((b[off].toInt() and 0xFF) shl 8) or (b[off + 1].toInt() and 0xFF)

    private fun writeU16(b: ByteArray, off: Int, value: Int) {
        b[off] = ((value ushr 8) and 0xFF).toByte()
        b[off + 1] = (value and 0xFF).toByte()
    }
}
