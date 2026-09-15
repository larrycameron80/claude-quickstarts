package com.quickstart.netlogger.blocklist

/**
 * An immutable, thread-safe set of blocked domains with subdomain matching.
 *
 * A lookup for `ads.tracker.example.com` is blocked if the set contains that exact name
 * OR any parent domain (`tracker.example.com`, `example.com`). This mirrors how hosts-
 * based blockers and Pi-hole behave.
 */
class Blocklist(domains: Set<String>) {
    private val blocked: Set<String> = domains

    val size: Int get() = blocked.size

    fun isBlocked(domain: String): Boolean {
        if (blocked.isEmpty()) return false
        var name = domain.lowercase().trimEnd('.')
        while (true) {
            if (name in blocked) return true
            val dot = name.indexOf('.')
            if (dot < 0) return false
            name = name.substring(dot + 1)
        }
    }

    companion object {
        val EMPTY = Blocklist(emptySet())

        /**
         * Parse hosts-format or bare-domain text. Lines may look like
         * `0.0.0.0 tracker.example.com`, `127.0.0.1 tracker.example.com`, or just
         * `tracker.example.com`. Comments (`#`) and blank lines are ignored.
         */
        private val IPV4 = Regex("""^\d{1,3}(\.\d{1,3}){3}$""")

        fun parse(text: String): Set<String> {
            val out = HashSet<String>()
            text.lineSequence().forEach { raw ->
                val line = raw.substringBefore('#').trim()
                if (line.isEmpty()) return@forEach
                val token = line.split(Regex("\\s+")).let { parts ->
                    when {
                        parts.size >= 2 -> parts[1] // hosts format: "IP domain"
                        else -> parts[0]
                    }
                }
                val domain = token.lowercase().trimEnd('.')
                val valid = domain.isNotEmpty() &&
                    domain != "localhost" &&
                    domain.contains('.') &&
                    !IPV4.matches(domain) // ignore bare IP literals (e.g. the sink address itself)
                if (valid) out.add(domain)
            }
            return out
        }
    }
}
