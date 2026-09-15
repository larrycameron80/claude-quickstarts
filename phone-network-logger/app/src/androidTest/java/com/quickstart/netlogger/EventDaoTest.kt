package com.quickstart.netlogger

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.quickstart.netlogger.data.AppDatabase
import com.quickstart.netlogger.data.ConnectionEvent
import com.quickstart.netlogger.data.EventCategory
import com.quickstart.netlogger.data.EventDao
import com.quickstart.netlogger.data.EventKind
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Instrumentation test for the Room event log: insertion, retrieval, and the aggregation
 * queries the dashboard and per-app rules depend on. Runs on a device/emulator against an
 * in-memory database.
 */
@RunWith(AndroidJUnit4::class)
class EventDaoTest {

    private lateinit var db: AppDatabase
    private lateinit var dao: EventDao

    @Before fun setUp() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        db = Room.inMemoryDatabaseBuilder(context, AppDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        dao = db.eventDao()
    }

    @After fun tearDown() = db.close()

    private fun event(
        kind: String,
        uid: Int,
        pkg: String,
        domain: String? = null,
        remote: String? = null,
        remotePort: Int = 0,
        protocol: String = "UDP",
        blocked: Boolean = false,
        category: String = EventCategory.NORMAL,
        ts: Long = System.currentTimeMillis(),
    ) = ConnectionEvent(
        timestamp = ts, kind = kind, domain = domain, uid = uid,
        packageName = pkg, appLabel = pkg, remoteAddress = remote, remotePort = remotePort,
        protocol = protocol, blocked = blocked, category = category,
    )

    @Test fun insertsAndCountsEvents() = runBlocking {
        dao.insert(event(EventKind.DNS_ALLOWED, uid = 1, pkg = "app.a", domain = "a.com"))
        dao.insert(event(EventKind.DNS_BLOCKED, uid = 1, pkg = "app.a", domain = "tracker.com", blocked = true, category = EventCategory.TRACKER))
        dao.insert(event(EventKind.TCP_CONNECT, uid = 2, pkg = "app.b", remote = "1.2.3.4", remotePort = 443, protocol = "TCP", category = EventCategory.CONNECTION))

        assertEquals(3, dao.all().size)
        assertEquals(3, dao.totalCount().first())
        assertEquals(1, dao.blockedCount().first())
    }

    @Test fun aggregatesTrafficByApp() = runBlocking {
        repeat(3) { dao.insert(event(EventKind.DNS_ALLOWED, uid = 10, pkg = "app.x", domain = "x$it.com")) }
        dao.insert(event(EventKind.DNS_BLOCKED, uid = 10, pkg = "app.x", domain = "t.com", blocked = true))
        dao.insert(event(EventKind.TCP_CONNECT, uid = 20, pkg = "app.y", remote = "9.9.9.9", remotePort = 53, category = EventCategory.CONNECTION))

        val summary = dao.trafficByApp().first()
        val x = summary.first { it.uid == 10 }
        assertEquals(4, x.total)
        assertEquals(1, x.blocked)
        // Ordered by total desc, so the busiest app (uid 10) comes first.
        assertEquals(10, summary.first().uid)
    }

    @Test fun topBlockedDomainsRanksByHits() = runBlocking {
        repeat(5) { dao.insert(event(EventKind.DNS_BLOCKED, uid = 1, pkg = "a", domain = "ads.example", blocked = true)) }
        repeat(2) { dao.insert(event(EventKind.DNS_BLOCKED, uid = 1, pkg = "a", domain = "beacon.example", blocked = true)) }

        val top = dao.topBlockedDomains().first()
        assertEquals("ads.example", top.first().domain)
        assertTrue(top.first().hits >= top.last().hits)
    }

    @Test fun clearEmptiesTheLog() = runBlocking {
        dao.insert(event(EventKind.DNS_ALLOWED, uid = 1, pkg = "a", domain = "a.com"))
        dao.clear()
        assertEquals(0, dao.all().size)
    }
}
