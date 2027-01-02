package com.jobhunt.app.ui

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.core.content.FileProvider
import com.jobhunt.app.data.Api
import com.jobhunt.app.data.ApiException
import com.jobhunt.app.data.Task
import com.jobhunt.app.data.TaskRef
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File

val LocalApp = staticCompositionLocalOf<AppState> { error("No AppState") }

class AppState(val api: Api, private val context: Context, private val scope: CoroutineScope) {
    val snackbar = SnackbarHostState()
    /** Goes up whenever something on the computer changed, so open screens read again. */
    var changes by mutableIntStateOf(0)
    var task by mutableStateOf<Task?>(null)
    var working by mutableStateOf(false)

    fun say(text: String) { scope.launch { snackbar.currentSnackbarData?.dismiss(); snackbar.showSnackbar(text) } }

    /** Runs one change at a time and says what went wrong. */
    fun run(done: String? = null, work: suspend () -> Unit) {
        if (working) return
        working = true
        scope.launch {
            try { work(); changes++; if (done != null) say(done) }
            catch (e: ApiException) { say(e.message.orEmpty()) }
            finally { working = false }
        }
    }

    fun search() = run { watch(api.send<TaskRef>("POST", "/commands", buildJsonObject { put("text", "RUN") }).taskId) }

    fun daily() = run { watch(api.send<TaskRef>("POST", "/daily/start", buildJsonObject {}).taskId) }

    /** Searches and preparing go on at the computer. Follow one until it ends. */
    fun watch(id: Int?) {
        if (id == null) return
        scope.launch {
            var misses = 0
            while (true) {
                val t = try { api.get<Task>("/tasks/$id").also { misses = 0 } } catch (e: ApiException) { if (++misses == 5) { task = null; say(e.message.orEmpty()); return@launch }; null }
                if (t != null) { task = t; if (t.status != "RUNNING") break }
                delay(1500)
            }
            val t = task ?: return@launch
            task = null; changes++
            say(t.error ?: if (t.status == "STOPPED") "Stopped" else t.log.lastOrNull()?.message ?: "Done")
        }
    }

    /** Picks up work that was already running when the app opened. */
    fun resume() { scope.launch { runCatching { api.get<List<Task>>("/tasks").firstOrNull { it.status == "RUNNING" }?.let { watch(it.id) } } } }
    fun stop() = run { api.bytes("POST", "/stop") }

    fun browse(url: String) = start(Intent(Intent.ACTION_VIEW, Uri.parse(url)), "No app can open this link")
    fun copy(label: String, text: String) {
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(label, text))
        if (Build.VERSION.SDK_INT < 33) say("Copied")  // newer versions of Android show this themselves
    }

    fun openResume(id: Int, name: String, share: Boolean) = scope.launch {
        try {
            val data = api.bytes("GET", "/resumes/$id/file/pdf")
            val file = withContext(Dispatchers.IO) { File(context.cacheDir, "resumes").apply { mkdirs() }.resolve(name.replace(Regex("[^\\w.-]"), "_").removeSuffix(".pdf") + ".pdf").apply { writeBytes(data) } }
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
            val intent = if (share) Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uri).apply { clipData = ClipData.newRawUri(name, uri) }.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null)
            else Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            start(intent, "Install a PDF reader to open this, or share it instead")
        } catch (e: ApiException) { say(e.message.orEmpty()) } catch (_: java.io.IOException) { say("The resume couldn’t be saved on this phone. Free some space and try again.") }
    }.let { }

    private fun start(intent: Intent, missing: String) { try { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: ActivityNotFoundException) { say(missing) } catch (_: SecurityException) { say(missing) } }
}
