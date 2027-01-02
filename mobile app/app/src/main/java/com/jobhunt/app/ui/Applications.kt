package com.jobhunt.app.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.jobhunt.app.R
import com.jobhunt.app.data.Application
import com.jobhunt.app.data.Field
import com.jobhunt.app.data.PastePack
import com.jobhunt.app.data.day
import com.jobhunt.app.data.words
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private val GROUPS = listOf("All" to null, "To do" to setOf("SHORTLISTED", "PREPARED", "NEEDS YOU", "READY FOR REVIEW"), "Applied" to setOf("SUBMITTED", "UNDER REVIEW", "ASSESSMENT"), "Interviews and offers" to setOf("INTERVIEW", "OFFER"), "Closed" to setOf("REJECTED", "WITHDRAWN", "CLOSED"))

@Composable fun Applications(go: (String) -> Unit) {
    val app = LocalApp.current
    var group by rememberSaveable { mutableIntStateOf(0) }
    val state = load { app.api.get<List<Application>>("/applications") }
    Screen("Applications") { p ->
        Column(Modifier.padding(p)) {
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(16.dp, 4.dp), Arrangement.spacedBy(8.dp)) { GROUPS.forEachIndexed { i, (label, _) -> FilterChip(group == i, { group = i }, { Text(label) }) } }
            Page(state, PaddingValues(0.dp)) { all ->
                val rows = all.filter { a -> GROUPS[group].second?.contains(a.status) ?: true }
                item {
                    if (rows.isEmpty()) Panel { Text(if (all.isEmpty()) "Nothing here yet. Open a job and prepare it, or add it to your shortlist." else "No applications in this group.") }
                    else Panel(flush = true) {
                        rows.forEachIndexed { i, a ->
                            Line({ go(if (a.status == "SHORTLISTED") "job/${a.jobId}" else "application/${a.id}") }) {
                                Column(Modifier.weight(1f)) { Text(a.title, style = MaterialTheme.typography.titleMedium); Quiet(a.company + (a.appliedAt?.let { ", applied ${day(it)}" } ?: "")) }
                                Status(a.status)
                            }
                            if (i != rows.lastIndex) HorizontalDivider(color = Ink.line)
                        }
                    }
                }
            }
        }
    }
}

private val SENT = setOf("SUBMITTED", "UNDER REVIEW", "ASSESSMENT", "INTERVIEW", "REJECTED", "OFFER", "WITHDRAWN")

@Composable fun ApplicationDetail(id: Int, go: (String) -> Unit, back: () -> Unit) {
    val app = LocalApp.current
    val state = load(id) { app.api.get<Application>("/applications/$id") }
    val pack = load(id, state.value?.route) { if (state.value?.route == "BY_HAND") app.api.get<PastePack>("/applications/$id/paste-pack") else PastePack() }
    var editing by rememberSaveable { mutableStateOf<Int?>(null) }
    var applied by rememberSaveable { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    fun patch(done: String, body: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit) = app.run(done) { app.api.send<Application>("PATCH", "/applications/$id", buildJsonObject(body)) }

    Screen("Application", back, actions = { state.value?.let { a -> IconButton({ go("job/${a.jobId}") }) { Glyph(R.drawable.ic_briefcase, "Open the job") } } }) { p ->
        Page(state, p) { a ->
            val sent = a.status in SENT
            item {
                Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
                    Text(a.title, style = MaterialTheme.typography.headlineMedium)
                    Text(listOf(a.company, a.location).filter { it.isNotBlank() }.joinToString(", "), style = MaterialTheme.typography.bodyLarge)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Status(a.status)
                        val moves = a.moves.filter { it != "SUBMITTED" }
                        if (moves.isNotEmpty()) Box {
                            Plain("Change status", !app.working) { menu = true }
                            DropdownMenu(menu, { menu = false }, containerColor = androidx.compose.ui.graphics.Color.White) { moves.forEach { m -> DropdownMenuItem({ Text(words(m)) }, { menu = false; patch("Status changed") { put("status", m) } }) } }
                        }
                    }
                }
            }
            if (!sent && a.route != "BY_HAND") item { Notice(if (a.status == "READY FOR REVIEW") "The form is filled. Check it and submit it on your computer, where the employer’s page is open." else "Check the answers here. Filling the form and submitting it happen on your computer.", Ink.slate, Ink.slateWash) }
            if (!sent) item {
                Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                    if (a.route == "BY_HAND" && a.url.startsWith("http")) Primary("Open the posting", Modifier.fillMaxWidth()) { app.browse(a.url) }
                    Secondary("I’ve applied", Modifier.fillMaxWidth(), !app.working) { applied = true }
                }
            }
            if (sent) item {
                Panel("Follow-up") {
                    Labeled("Applied", day(a.appliedAt)); Labeled("The site said", a.confirmation.orEmpty())
                    if (a.followUpDone) Text("Followed up.") else if (a.followUpAt != null) { Labeled("Follow up on", day(a.followUpAt)); Secondary("I’ve followed up", enabled = !app.working) { patch("Saved") { put("follow_up_done", true) } } }
                }
            }
            if (a.resumeId != null) item { Panel("Resume", flush = true) { ResumeLine(a.resumeId, a.resumeName ?: "Resume", "PDF, made for this job") } }
            pack.value?.items?.takeIf { it.isNotEmpty() && !sent }?.let { items ->
                item {
                    Panel("Copy into the form", flush = true) {
                        items.forEachIndexed { i, x ->
                            Row(Modifier.fillMaxWidth().padding(start = 16.dp, top = 10.dp, bottom = 10.dp, end = 4.dp)) {
                                Column(Modifier.weight(1f)) { Quiet(x.label); if (x.text.isBlank()) Status("NEEDS YOU") else Text(x.text) }
                                if (x.text.isNotBlank()) IconButton({ app.copy(x.label, x.text) }) { Glyph(R.drawable.ic_copy, "Copy ${x.label}") }
                            }
                            if (i != items.lastIndex) HorizontalDivider(color = Ink.line)
                        }
                    }
                }
            }
            a.review?.takeIf { !sent && it.rows.isNotEmpty() }?.let { card ->
                item { Panel("What the form holds now") { card.rows.forEach { r -> Column { Quiet(r.label); Text(if (r.leftForYou) "Left for you" else r.value.ifBlank { "Empty" }); if (r.problem.isNotBlank()) Text(r.problem, color = Ink.red, style = MaterialTheme.typography.bodySmall) } } } }
            }
            if (a.fields.isNotEmpty()) item {
                Panel("Answers", flush = true) {
                    a.fields.forEachIndexed { i, f ->
                        val can = !sent && f.status != "LEFT FOR YOU" && f.type != "file"
                        Line(if (can) ({ editing = i }) else null) {
                            Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                                Quiet(f.label + if (f.required) "" else " (optional)")
                                Text(if (f.value == "[resume]") "Your resume for this job" else f.value.ifBlank { if (f.status == "LEFT FOR YOU") "Answer this in the form yourself" else "No answer yet" })
                                if (f.status == "NEEDS YOU") Status(f.status)
                            }
                            if (can) Glyph(R.drawable.ic_pencil, "Edit", Ink.grey, 18)
                        }
                        if (i != a.fields.lastIndex) HorizontalDivider(color = Ink.line)
                    }
                }
            }
            item { Notes(a.notes) { text -> patch("Notes saved") { put("notes", text) } } }
            if (a.events.isNotEmpty()) item { Panel("History") { a.events.forEach { e -> Column { Text(words(e.status), style = MaterialTheme.typography.titleSmall); Quiet(listOf(day(e.at), e.note).filter { it.isNotBlank() }.joinToString(". ")) } } } }
        }
    }

    val field = editing?.let { state.value?.fields?.getOrNull(it) }
    if (field != null) Edit(field, { editing = null }) { value, remember ->
        val index = editing!!; editing = null
        app.run("Answer saved") { app.api.send<Application>("PUT", "/applications/$id/answers", buildJsonArray { addJsonObject { put("index", index); put("value", value); put("remember", remember) } }) }
    }
    if (applied) AlertDialog({ applied = false }, title = { Text("Have you applied?") }, text = { Text("This records the application as sent today and sets a follow-up for six working days later. It doesn’t send anything.") }, containerColor = androidx.compose.ui.graphics.Color.White,
        confirmButton = { Plain("Yes, I applied") { applied = false; app.run("Recorded as applied") { app.api.send<Application>("POST", "/applications/$id/mark-submitted", buildJsonObject { }) } } }, dismissButton = { Plain("Not yet") { applied = false } })
}

@Composable private fun Notes(saved: String, save: (String) -> Unit) {
    var text by rememberSaveable(saved) { mutableStateOf(saved) }
    Panel("Notes") {
        OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth(), label = { Text("Only you see these") }, minLines = 2)
        if (text != saved) Secondary("Save notes", enabled = !LocalApp.current.working) { save(text) }
    }
}

@Composable private fun Edit(f: Field, onClose: () -> Unit, onSave: (String, Boolean) -> Unit) {
    var value by rememberSaveable { mutableStateOf(f.value) }
    var remember by rememberSaveable { mutableStateOf(false) }
    AlertDialog(onClose, containerColor = androidx.compose.ui.graphics.Color.White, title = { Text(f.label, style = MaterialTheme.typography.titleLarge) }, text = {
        Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
            if (f.why.isNotBlank()) Quiet(f.why)
            if (f.options.isNotEmpty()) f.options.forEach { o -> Row(Modifier.fillMaxWidth().selectable(value == o, role = Role.RadioButton) { value = o }.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) { RadioButton(value == o, null); Text(o, Modifier.padding(start = 12.dp)) } }
            else OutlinedTextField(value, { value = it }, Modifier.fillMaxWidth(), label = { Text("Your answer") }, minLines = if (f.type == "textarea") 4 else 1)
            Row(Modifier.fillMaxWidth().toggleable(remember, role = Role.Checkbox) { remember = it }.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) { Checkbox(remember, null); Text("Use this answer next time too", Modifier.padding(start = 12.dp)) }
        }
    }, confirmButton = { Plain("Save") { onSave(value.trim(), remember) } }, dismissButton = { Plain("Cancel") { onClose() } })
}
