package com.jobhunt.app.ui

import android.net.Uri
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.jobhunt.app.R
import com.jobhunt.app.data.Draft
import com.jobhunt.app.data.Job
import com.jobhunt.app.data.JobPage
import com.jobhunt.app.data.TaskRef
import com.jobhunt.app.data.number
import com.jobhunt.app.data.posted
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

@Composable fun Jobs(go: (String) -> Unit) {
    val app = LocalApp.current
    var show by rememberSaveable { mutableStateOf("all") }
    var text by rememberSaveable { mutableStateOf("") }
    var query by rememberSaveable { mutableStateOf("") }
    var limit by rememberSaveable { mutableIntStateOf(50) }
    LaunchedEffect(text) { delay(350); if (query != text.trim()) { query = text.trim(); limit = 50 } }
    val state = load(show, query, limit) {
        if (show == "list") app.api.get<List<Job>>("/jobs/ranked").let { all -> all.filter { query.isEmpty() || query.lowercase() in "${it.title} ${it.company} ${it.location}".lowercase() }.let { JobPage(it.size, it) } }
        else app.api.get("/jobs?limit=$limit&q=${Uri.encode(query)}&shortlisted=${show == "shortlist"}")
    }
    Screen("Jobs", actions = { IconButton({ go("add") }) { Glyph(R.drawable.ic_plus, "Add a job") } }) { p ->
        Column(Modifier.padding(p)) {
            OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), placeholder = { Text("Title, company or city") }, singleLine = true, leadingIcon = { Glyph(R.drawable.ic_search, tint = Ink.grey) },
                trailingIcon = { if (text.isNotEmpty()) IconButton({ text = "" }) { Glyph(R.drawable.ic_x, "Clear", Ink.grey) } }, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search))
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(16.dp, 8.dp), Arrangement.spacedBy(8.dp)) {
                listOf("all" to "All", "list" to "Latest top 10", "shortlist" to "Shortlist").forEach { (k, l) -> FilterChip(show == k, { show = k; limit = 50 }, { Text(l) }) }
            }
            Page(state, androidx.compose.foundation.layout.PaddingValues(0.dp)) { r ->
                item {
                    if (r.jobs.isEmpty()) Panel { Text(when { query.isNotEmpty() -> "No jobs match “$query”."; show == "shortlist" -> "Save jobs to your shortlist and they’ll be here."; else -> "No jobs yet. Run a search from Overview, or add one yourself." }) }
                    else Panel(flush = true) { r.jobs.forEachIndexed { i, j -> JobLine(j, i == r.jobs.lastIndex) { go("job/${j.id}") } } }
                }
                if (r.jobs.size < r.total && limit < 200) item { Secondary("Show more", enabled = !state.busy) { limit += 50 } }
                else if (r.jobs.size < r.total) item { Quiet("Showing ${r.jobs.size} of ${r.total}. Search to narrow it down.") }
            }
        }
    }
}

private val PARTS = listOf("skills" to "Skills", "experience" to "Experience", "location" to "City and work mode", "freshness" to "Freshness", "salary" to "Salary")

@OptIn(ExperimentalLayoutApi::class)
@Composable fun JobDetail(id: Int, go: (String) -> Unit, back: () -> Unit) {
    val app = LocalApp.current
    val state = load(id) { app.api.get<Job>("/jobs/$id") }
    var pasted by rememberSaveable { mutableStateOf("") }
    var open by rememberSaveable { mutableStateOf(false) }
    Screen("Job", back, actions = {
        state.value?.let { j ->
            IconButton({ app.run(if (j.shortlisted) "Removed from shortlist" else "Shortlisted") { app.api.send<Job>("PATCH", "/jobs/$id", buildJsonObject { put("shortlisted", !j.shortlisted) }) } }) { Glyph(if (j.shortlisted) R.drawable.ic_bookmark_check else R.drawable.ic_bookmark, if (j.shortlisted) "Remove from shortlist" else "Shortlist", if (j.shortlisted) Ink.burgundy else Ink.charcoal) }
            if (j.url.startsWith("http")) IconButton({ app.browse(j.url) }) { Glyph(R.drawable.ic_external_link, "Open the posting") }
        }
    }) { p ->
        Page(state, p) { j ->
            item {
                Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
                    Text(j.title, style = MaterialTheme.typography.headlineMedium)
                    Text(listOfNotNull(j.company, j.location.ifBlank { null }, j.workMode).joinToString(", "), style = MaterialTheme.typography.bodyLarge)
                    Quiet(posted(j.postedAt) + (j.salary?.let { ". $it" } ?: ""))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { (listOfNotNull(j.applicationStatus?.takeIf { j.started }) + j.flags).distinct().forEach { Status(it) } }
                }
            }
            if (j.breakdown.scam.isNotEmpty()) item { Notice(j.breakdown.scam.joinToString("\n"), Ink.red, Ink.redWash) }
            item {
                when {
                    j.started -> Primary("Open application", Modifier.fillMaxWidth()) { go("application/${j.applicationId}") }
                    j.description.isBlank() -> Panel("Paste the description") {
                        Text("Without it there’s no real score and no resume. Open the posting, copy the text and paste it here.")
                        OutlinedTextField(pasted, { pasted = it }, Modifier.fillMaxWidth(), label = { Text("Job description") }, minLines = 4, maxLines = 10)
                        Primary("Save and score", enabled = pasted.isNotBlank() && !app.working) { app.run("Scored again") { app.api.send<Job>("PATCH", "/jobs/$id", buildJsonObject { put("description", pasted) }) } }
                    }
                    else -> Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
                        Primary("Prepare resume and answers", Modifier.fillMaxWidth(), app.task == null && !app.working && "SCAM RISK" !in j.flags && "ALREADY APPLIED" !in j.flags) {
                            app.run { app.watch(app.api.send<TaskRef>("POST", "/applications/prepare", buildJsonObject { put("job_ids", JsonArray(listOf(JsonPrimitive(id)))) }).taskId) }
                        }
                        Quiet("Nothing is sent to the employer.")
                    }
                }
            }
            item {
                Panel("Match: ${number(j.score)} of 100") {
                    PARTS.forEach { (k, label) ->
                        val part = j.breakdown.parts[k] ?: return@forEach
                        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { Text(label, style = MaterialTheme.typography.titleSmall); Quiet("${number(part.points)} of ${number(part.max)}") }
                            LinearProgressIndicator({ if (part.max > 0) (part.points / part.max).toFloat() else 0f }, Modifier.fillMaxWidth(), if (part.max > 0 && part.points / part.max >= .7) Ink.green else Ink.burgundy, Ink.line, gapSize = 0.dp, drawStopIndicator = {})
                            Quiet(part.why)
                        }
                    }
                }
            }
            j.breakdown.parts["skills"]?.takeIf { it.matched.isNotEmpty() || it.missing.isNotEmpty() }?.let { s ->
                item { Panel("Required skills") { Chips("In your profile", s.matched, true); Chips("Missing", s.missing, false) } }
            }
            if (j.resumes.isNotEmpty()) item { Panel("Resumes", flush = true) { j.resumes.forEach { r -> ResumeLine(r.id, r.filename, "Version ${r.version}") } } }
            if (j.description.isNotBlank()) item {
                Panel("Description") {
                    Text(if (open) j.description else j.description.take(600) + if (j.description.length > 600) "…" else "")
                    if (j.description.length > 600) Plain(if (open) "Show less" else "Read all") { open = !open }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable private fun Chips(label: String, items: List<String>, good: Boolean) {
    if (items.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(6.dp)) { Quiet(label); FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { items.forEach { Tag(it, if (good) Ink.green else Ink.red, if (good) Ink.greenWash else Ink.redWash) } } }
}

@Composable fun ResumeLine(id: Int, name: String, detail: String) {
    val app = LocalApp.current
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, top = 8.dp, bottom = 8.dp, end = 4.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) { Text(name.replace('_', ' '), style = MaterialTheme.typography.titleSmall); Quiet(detail) }
        IconButton({ app.openResume(id, name, false) }) { Glyph(R.drawable.ic_file_text, "Open PDF") }
        IconButton({ app.openResume(id, name, true) }) { Glyph(R.drawable.ic_share_2, "Share PDF") }
    }
}

private val LINK = Regex("https?://\\S+")
private fun Draft.text(key: String) = (this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()

@Composable fun AddJob(shared: String?, onShared: () -> Unit, back: () -> Unit, onSaved: (Int) -> Unit) {
    val app = LocalApp.current
    var source by rememberSaveable { mutableStateOf("") }
    var draft by remember { mutableStateOf<Draft?>(null) }
    var title by rememberSaveable { mutableStateOf("") }; var company by rememberSaveable { mutableStateOf("") }
    var location by rememberSaveable { mutableStateOf("") }; var description by rememberSaveable { mutableStateOf("") }

    fun read(text: String) = app.run {
        val link = LINK.find(text)?.value
        // A shared message around a link says less than the page does. A long paste is the description itself.
        val d: Draft = if (link != null && text.length < 400) app.api.send("POST", "/jobs/read-url", buildJsonObject { put("url", link) }) else app.api.send("POST", "/jobs/read-text", buildJsonObject { put("text", text) })
        draft = d; title = d.text("title"); company = d.text("company"); location = d.text("location"); description = d.text("description")
    }
    LaunchedEffect(shared) { if (shared != null) { source = shared; onShared(); read(shared) } }

    Screen("Add a job", back) { p ->
        Column(Modifier.padding(p).imePadding().verticalScroll(rememberScrollState()).padding(16.dp, 4.dp, 16.dp, 28.dp), Arrangement.spacedBy(16.dp)) {
            Panel {
                Text("Paste a link to the job, or its description. You can also share a link to JobHunt from another app.")
                OutlinedTextField(source, { source = it }, Modifier.fillMaxWidth(), label = { Text("Link or description") }, minLines = 2, maxLines = 6)
                Secondary(if (app.working) "Reading…" else "Read it", enabled = source.trim().length >= 20 && !app.working) { read(source.trim()) }
            }
            draft?.let { d ->
                d.text("note").ifBlank { null }?.let { Notice(it) }
                Panel("Check the details") {
                    OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text("Job title") }, singleLine = true)
                    OutlinedTextField(company, { company = it }, Modifier.fillMaxWidth(), label = { Text("Company") }, singleLine = true)
                    OutlinedTextField(location, { location = it }, Modifier.fillMaxWidth(), label = { Text("City") }, singleLine = true)
                    OutlinedTextField(description, { description = it }, Modifier.fillMaxWidth(), label = { Text("Description") }, minLines = 4, maxLines = 12)
                    Primary("Save job", Modifier.fillMaxWidth(), title.trim().length >= 2 && company.isNotBlank() && !app.working) {
                        app.run("Job saved") {
                            val body = d.filterKeys { it in KEEP }.filterValues { it !is JsonNull } + mapOf("title" to title.trim(), "company" to company.trim(), "location" to location.trim(), "description" to description.trim()).mapValues { JsonPrimitive(it.value) }
                            onSaved(app.api.send<Job>("POST", "/jobs", JsonObject(body)).id)
                        }
                    }
                }
            }
        }
    }
}
private val KEEP = setOf("source", "company_slug", "external_id", "work_mode", "posted_at", "url", "apply_url", "salary")
