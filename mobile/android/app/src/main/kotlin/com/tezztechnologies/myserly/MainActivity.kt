package com.tezztechnologies.myserly

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

/** What the app asks of the phone itself: reading a photo's text, and what was shared to it (lib/receipts.dart). */
class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "myserly/phone").setMethodCallHandler { call, result ->
            when (call.method) {
                "shared" -> result.success(ShareActivity.waiting(this))
                "forget" -> {
                    ShareActivity.forget(this, call.arguments as String)
                    result.success(null)
                }
                "read" -> read(call.arguments as String, result)
                else -> result.notImplemented()
            }
        }
    }

    private fun read(path: String, result: MethodChannel.Result) {
        val image = try {
            InputImage.fromFilePath(this, Uri.fromFile(File(path)))
        } catch (e: Exception) {
            return result.error("unreadable", e.message, null)
        }
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        recognizer.process(image)
            .addOnSuccessListener { found ->
                result.success(found.textBlocks.flatMap { it.lines }.mapNotNull { line ->
                    line.boundingBox?.let { mapOf("text" to line.text, "left" to it.left, "top" to it.top, "bottom" to it.bottom) }
                })
            }
            .addOnFailureListener { result.error("unreadable", it.message, null) }
            .addOnCompleteListener { recognizer.close() }
    }
}
