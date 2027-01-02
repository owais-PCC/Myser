package com.tezztechnologies.myserly

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.core.content.IntentCompat
import java.io.File
import kotlin.concurrent.thread

/**
 * Takes receipts shared from another app, such as the gallery or WhatsApp, and lets the person carry on there.
 * They wait on the phone until they are checked in Myserly (ADR-047).
 */
class ShareActivity : Activity() {
    companion object {
        private const val MOST = 20

        private fun folder(context: Context) = File(context.filesDir, "shared")

        /** The receipts that wait, oldest first. */
        fun waiting(context: Context): List<String> =
            folder(context).listFiles { f -> !f.name.endsWith(".part") }.orEmpty().sortedBy { it.name }.map { it.path }

        /** Only ever deletes one of the receipts that wait. */
        fun forget(context: Context, path: String) {
            File(folder(context), File(path).name).delete()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val shared = if (intent.action == Intent.ACTION_SEND_MULTIPLE) IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
        else listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
        thread {
            val taken = shared.take(MOST)
            val now = System.currentTimeMillis()
            // The files may only be read while this screen is open.
            val kept = taken.withIndex().count { (i, uri) -> keep(uri, "%d-%02d".format(now, i)) }
            val message = when {
                kept == 0 -> "Myserly couldn’t read that. Try a photo or a PDF."
                kept < shared.size -> "$kept of ${shared.size} receipts saved. Share the others again."
                kept == 1 -> "Receipt saved. Open Myserly when you’re ready to check it."
                else -> "$kept receipts saved. Open Myserly when you’re ready to check them."
            }
            runOnUiThread {
                Toast.makeText(applicationContext, message, Toast.LENGTH_LONG).show()
                finish()
            }
        }
    }

    private fun keep(uri: Uri, name: String): Boolean {
        // Only what another app hands over, never a path into this app's own files.
        if (uri.scheme != "content" || uri.authority?.startsWith(packageName) == true) return false
        val part = File(folder(this).apply { mkdirs() }, "$name.part")
        return try {
            contentResolver.openInputStream(uri)?.use { from -> part.outputStream().use(from::copyTo) } != null && part.length() > 0 && part.renameTo(File(part.parentFile, name))
        } catch (e: Exception) {
            false
        } finally {
            part.delete()
        }
    }
}
