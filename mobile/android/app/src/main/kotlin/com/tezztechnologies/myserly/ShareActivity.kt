package com.tezztechnologies.myserly

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.core.content.IntentCompat
import java.io.File
import kotlin.concurrent.thread

/**
 * Takes a receipt shared from another app, such as the gallery or WhatsApp, and brings Myserly to the front.
 * It copies the file first, because it may only be read while this screen is open.
 */
class ShareActivity : Activity() {
    companion object {
        @Volatile
        var received: String? = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
        thread {
            received = uri?.let(::copy)
            runOnUiThread {
                packageManager.getLaunchIntentForPackage(packageName)?.let(::startActivity)
                finish()
            }
        }
    }

    private fun copy(uri: Uri): String? = try {
        // Only what another app hands over, never a path into this app's own files.
        if (uri.scheme != "content" || uri.authority?.startsWith(packageName) == true) null
        else contentResolver.openInputStream(uri)?.use { from ->
            val folder = File(cacheDir, "shared").apply { deleteRecursively(); mkdirs() }
            File(folder, "receipt").apply { outputStream().use(from::copyTo) }.path
        }
    } catch (e: Exception) {
        null
    }
}
