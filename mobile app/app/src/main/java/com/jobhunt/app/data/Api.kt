package com.jobhunt.app.data

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

data class Connection(val url: String, val code: String)
class ApiException(message: String, val code: String = "") : Exception(message)

/** Accepts "192.168.1.5:8000" as well as a full address. Null when it can't be one. */
fun cleanAddress(text: String): String? {
    val t = text.trim().trimEnd('/')
    val url = (if ("://" in t) t else "http://$t").toHttpUrlOrNull() ?: return null
    return if (t.isEmpty() || url.encodedPath != "/") null else url.toString().trimEnd('/')
}

/** Reads the code shown under Settings, Phone on the computer. */
fun readPairing(text: String): Connection? {
    if (!text.startsWith("jobhunt://connect?")) return null
    val query = "http://x/?${text.substringAfter('?')}".toHttpUrlOrNull() ?: return null
    val url = cleanAddress(query.queryParameter("url").orEmpty()) ?: return null
    return query.queryParameter("code")?.takeIf { it.isNotBlank() }?.let { Connection(url, it) }
}

class ConnectionStore(context: Context) {
    private val prefs = context.getSharedPreferences("connection", Context.MODE_PRIVATE)
    fun load(): Connection? = prefs.getString("url", null)?.let { Connection(it, prefs.getString("code", "").orEmpty()) }
    fun save(c: Connection?) = prefs.edit().clear().apply { if (c != null) putString("url", c.url).putString("code", c.code) }.apply()
}

class Api(val connection: Connection) {
    @PublishedApi internal val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }

    suspend fun bytes(method: String, path: String, body: RequestBody? = null): ByteArray = withContext(Dispatchers.IO) {
        val request = try {
            Request.Builder().url("${connection.url}/api$path").header("X-JobHunt", "1").header("X-Access-Token", connection.code)
                .method(method, body ?: if (method == "GET" || method == "DELETE") null else ByteArray(0).toRequestBody()).build()
        } catch (_: IllegalArgumentException) { // a code or address with characters that can't be sent
            throw ApiException("The address or code isn’t right. Connect this phone again.", "BAD_CONNECTION")
        }
        try {
            client.newCall(request).execute().use { res ->
                val data = res.body?.bytes() ?: ByteArray(0)
                if (!res.isSuccessful) {
                    val p = runCatching { json.decodeFromString<Problem>(data.decodeToString()) }.getOrNull()
                    throw ApiException(p?.message?.ifBlank { null } ?: "Something went wrong (HTTP ${res.code})", p?.code.orEmpty())
                }
                data
            }
        } catch (_: IOException) {
            throw ApiException("Can’t reach your computer. Check that JobHunt is running there and that both are on the same network.", "OFFLINE")
        }
    }

    suspend inline fun <reified T> call(method: String, path: String, body: RequestBody? = null): T {
        val text = bytes(method, path, body).decodeToString()
        try { return json.decodeFromString(text) }
        catch (_: IllegalArgumentException) { throw ApiException(UNREADABLE, "UNREADABLE") } // every serialization error is one of these
    }
    suspend inline fun <reified T> get(path: String): T = call("GET", path)
    suspend inline fun <reified T> send(method: String, path: String, body: JsonElement): T = call(method, path, body.toString().toRequestBody(JSON))

    /** Passes only when a JobHunt backend answers and accepts the code. */
    suspend fun check() { if (!call<Session>("GET", "/session").ok) throw ApiException(UNREADABLE, "UNREADABLE") }

    suspend fun importResume(name: String, data: ByteArray, track: String): Imported = call(
        "POST", "/profile/import?track=${Uri.encode(track)}",
        MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("file", name, data.toRequestBody("application/octet-stream".toMediaType())).build(),
    )

    companion object {
        const val UNREADABLE = "The reply wasn’t understood. Check the address, and update the app and the backend to the same version."
        val JSON = "application/json".toMediaType()
        private val client = OkHttpClient.Builder().connectTimeout(6, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
    }
}
