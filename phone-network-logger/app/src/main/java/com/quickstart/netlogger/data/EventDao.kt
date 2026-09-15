package com.quickstart.netlogger.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

data class AppTrafficSummary(
    val packageName: String?,
    val appLabel: String?,
    val uid: Int,
    val total: Int,
    val blocked: Int,
)

data class DomainCount(
    val domain: String?,
    val hits: Int,
    val blocked: Boolean,
)

@Dao
interface EventDao {
    @Insert
    suspend fun insert(event: ConnectionEvent): Long

    @Query("SELECT * FROM events ORDER BY timestamp DESC LIMIT :limit")
    fun recent(limit: Int = 500): Flow<List<ConnectionEvent>>

    @Query("SELECT * FROM events WHERE blocked = 1 ORDER BY timestamp DESC LIMIT :limit")
    fun recentBlocked(limit: Int = 500): Flow<List<ConnectionEvent>>

    @Query("SELECT COUNT(*) FROM events")
    fun totalCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM events WHERE blocked = 1")
    fun blockedCount(): Flow<Int>

    @Query(
        """
        SELECT packageName, appLabel, uid,
               COUNT(*) AS total,
               IFNULL(SUM(CASE WHEN blocked = 1 THEN 1 ELSE 0 END), 0) AS blocked
        FROM events
        GROUP BY uid
        ORDER BY total DESC
        LIMIT :limit
        """,
    )
    fun trafficByApp(limit: Int = 100): Flow<List<AppTrafficSummary>>

    @Query(
        """
        SELECT domain, COUNT(*) AS hits, blocked
        FROM events
        WHERE blocked = 1
        GROUP BY domain
        ORDER BY hits DESC
        LIMIT :limit
        """,
    )
    fun topBlockedDomains(limit: Int = 100): Flow<List<DomainCount>>

    @Query("SELECT * FROM events ORDER BY timestamp ASC")
    suspend fun all(): List<ConnectionEvent>

    @Query("DELETE FROM events")
    suspend fun clear()

    @Query("DELETE FROM events WHERE timestamp < :cutoff")
    suspend fun deleteOlderThan(cutoff: Long)
}
