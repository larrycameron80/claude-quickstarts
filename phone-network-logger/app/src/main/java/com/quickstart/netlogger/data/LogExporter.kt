package com.quickstart.netlogger.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Exports the captured event log to a CSV file and shares it via the Android share sheet. */
object LogExporter {

    private val fileStamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US)
    private val rowStamp = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)

    /** Write all events to a CSV in cache and return a shareable content:// Uri. */
    suspend fun exportCsv(context: Context): Uri = withContext(Dispatchers.IO) {
        val events = AppDatabase.get(context).eventDao().all()
        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        val file = File(dir, "netlogger-${fileStamp.format(Date())}.csv")

        file.bufferedWriter().use { out ->
            out.write("timestamp,kind,domain,app,package,uid,remote,remote_port,protocol,blocked,category\n")
            events.forEach { e ->
                out.write(
                    listOf(
                        rowStamp.format(Date(e.timestamp)),
                        e.kind,
                        e.domain.orEmpty(),
                        e.appLabel.orEmpty(),
                        e.packageName.orEmpty(),
                        e.uid.toString(),
                        e.remoteAddress.orEmpty(),
                        e.remotePort.toString(),
                        e.protocol,
                        e.blocked.toString(),
                        e.category,
                    ).joinToString(",") { csvEscape(it) },
                )
                out.write("\n")
            }
        }

        FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    }

    fun share(context: Context, uri: Uri) {
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/csv"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(
            Intent.createChooser(intent, "Export network log")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }

    private fun csvEscape(value: String): String =
        if (value.any { it == ',' || it == '"' || it == '\n' }) {
            "\"" + value.replace("\"", "\"\"") + "\""
        } else {
            value
        }
}
