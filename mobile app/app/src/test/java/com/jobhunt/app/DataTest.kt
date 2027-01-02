package com.jobhunt.app

import com.jobhunt.app.data.Api
import com.jobhunt.app.data.ApiException
import com.jobhunt.app.data.Connection
import com.jobhunt.app.data.Job
import com.jobhunt.app.data.cleanAddress
import com.jobhunt.app.data.posted
import com.jobhunt.app.data.readPairing
import com.jobhunt.app.data.words
import com.jobhunt.app.ui.obj
import com.jobhunt.app.ui.with
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.time.LocalDate

class DataTest {
    @Test fun addresses() {
        assertEquals("http://192.168.1.5:8000", cleanAddress(" 192.168.1.5:8000/ "))
        assertEquals("https://jobs.example.com", cleanAddress("https://jobs.example.com"))
        listOf("", "not an address", "http://x/path").forEach { assertNull(it, cleanAddress(it)) }
    }

    @Test fun pairingCode() {
        assertEquals(Connection("http://192.168.1.5:8000", "a-b_c"), readPairing("jobhunt://connect?url=http%3A%2F%2F192.168.1.5%3A8000&code=a-b_c"))
        listOf("https://example.com", "jobhunt://connect?url=&code=x", "jobhunt://connect?url=http%3A%2F%2Fa&code=").forEach { assertNull(it, readPairing(it)) }
    }

    @Test fun wording() {
        val today = LocalDate.of(2027, 1, 10)
        assertEquals("Posted 3 days ago", posted("2027-01-07", today)); assertEquals("Date not stated", posted(null, today)); assertEquals("Ready for review", words("READY FOR REVIEW"))
    }

    @Test fun savingKeepsWhatTheAppDoesNotKnow() {
        val p = Json.parseToJsonElement("""{"new_part":[1],"notice":{"days":null,"buyout":true}}""").jsonObject
        assertEquals("""{"new_part":[1],"notice":{"days":30,"buyout":true}}""", p.with("notice" to p.obj("notice").with("days" to JsonPrimitive(30))).toString())
    }

    @Test fun talksToTheBackend() = runBlocking {
        MockWebServer().use { s ->
            s.enqueue(MockResponse().setBody("""{"id":4,"title":"Engineer","work_mode":null,"salary":null,"unknown":1,"description":null}"""))
            s.enqueue(MockResponse().setResponseCode(401).setBody("""{"code":"ACCESS_TOKEN_REQUIRED","message":"Connect it again"}"""))
            val api = Api(Connection(s.url("/").toString().trimEnd('/'), "secret"))
            assertEquals("Engineer", api.get<Job>("/jobs/4").title)
            s.takeRequest().let { assertEquals("/api/jobs/4", it.path); assertEquals("secret", it.getHeader("X-Access-Token")); assertEquals("1", it.getHeader("X-JobHunt")) }
            try { api.get<Job>("/jobs/4"); fail() } catch (e: ApiException) { assertEquals("Connect it again", e.message); assertEquals("ACCESS_TOKEN_REQUIRED", e.code) }
        }
        // None of these may close the app: each has to arrive as an ApiException with something to read.
        listOf("कोड", "a\nb", "“code”").forEach { code -> try { Api(Connection("http://127.0.0.1:1", code)).check(); fail() } catch (e: ApiException) { assertEquals("BAD_CONNECTION", e.code) } }
        MockWebServer().use { s ->
            listOf("<!doctype html><title>Router</title>", "", "[]", "{}").forEach { s.enqueue(MockResponse().setBody(it)) }
            val api = Api(Connection(s.url("/").toString().trimEnd('/'), "x"))
            repeat(4) { try { api.check(); fail() } catch (e: ApiException) { assertEquals("UNREADABLE", e.code) } }
        }
        try { Api(Connection("http://127.0.0.1:1", "")).get<Job>("/jobs/4"); fail() } catch (e: ApiException) { assertTrue(e.code == "OFFLINE") }
    }
}
