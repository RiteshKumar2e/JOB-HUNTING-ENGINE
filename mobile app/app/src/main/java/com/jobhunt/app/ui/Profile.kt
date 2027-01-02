package com.jobhunt.app.ui

import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.jobhunt.app.data.ApiException
import com.jobhunt.app.data.Imported
import com.jobhunt.app.data.ProfileOut
import com.jobhunt.app.data.SearchRun
import com.jobhunt.app.data.TaskRef
import com.jobhunt.app.data.day
import com.jobhunt.app.data.list
import com.jobhunt.app.data.number
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

fun JsonObject.obj(key: String) = this[key] as? JsonObject ?: JsonObject(emptyMap())
fun JsonObject.objects(key: String) = (this[key] as? JsonArray).orEmpty().filterIsInstance<JsonObject>()
fun JsonObject.str(key: String) = (this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
fun JsonObject.num(key: String) = (this[key] as? JsonPrimitive)?.doubleOrNull
fun JsonObject.flag(key: String) = (this[key] as? JsonPrimitive)?.booleanOrNull
fun JsonObject.texts(key: String) = (this[key] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
/** Changes some values and keeps every other one, including those this app doesn't know. */
fun JsonObject.with(vararg changes: Pair<String, JsonElement>) = JsonObject(this + changes)
private fun strings(items: List<String>) = JsonArray(items.map { JsonPrimitive(it) })

@OptIn(ExperimentalLayoutApi::class)
@Composable fun Profile(go: (String) -> Unit) {
    val app = LocalApp.current
    val context = LocalContext.current
    val state = load { app.api.get<ProfileOut>("/profile") }
    var picked by remember { mutableStateOf<Uri?>(null) }
    var imported by remember { mutableStateOf<Imported?>(null) }
    var confirming by rememberSaveable { mutableStateOf(false) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { picked = it }

    Screen("Profile") { p ->
        Page(state, p) { d ->
            val me = d.profile; val wants = me.obj("preferences"); val person = me.obj("personal")
            item {
                val needed = d.checklist.filter { it.blocking && !it.done }.map { it.label.lowercase() }
                when {
                    d.confirmedAt != null -> Notice("You confirmed this profile on ${day(d.confirmedAt)}.", Ink.green, Ink.greenWash)
                    needed.isNotEmpty() -> Notice("Still needed before you can confirm: ${needed.joinToString(", ")}.")
                    else -> Notice("Is every line here true? Resumes and answers are built only from this.") { Primary("Yes, confirm it", enabled = !app.working) { confirming = true } }
                }
            }
            item {
                Panel("Resume") {
                    Text("Upload a PDF or Word file, up to 5 MB. You check what was read before it’s saved.")
                    Primary("Upload resume", enabled = !app.working) { picker.launch(arrayOf("application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")) }
                }
            }
            item {
                Panel("What you’re looking for", action = { Plain("Edit") { go("preferences") } }) {
                    Labeled("Target roles", wants.texts("target_roles").joinToString(", ").ifBlank { "Not set" }); Labeled("Cities", wants.texts("cities").joinToString(", ").ifBlank { "Not set" })
                    Labeled("Work modes", wants.texts("work_modes").joinToString(", ").ifBlank { "Any" }); Labeled("Experience", me.num("total_experience_months")?.let { "${number(it)} months" } ?: "Not set")
                    Labeled("Expected CTC", me.obj("compensation").num("expected_lpa")?.let { "${number(it)} LPA" } ?: "Not set"); Labeled("Notice period", me.obj("notice").num("days")?.let { "${number(it)} days" } ?: "Not set")
                }
            }
            item { Panel("You") { listOf("name" to "Name", "email" to "Email", "phone" to "Phone", "city" to "City").forEach { (k, l) -> Labeled(l, person.str(k)) } } }
            me.objects("tracks").forEach { t ->
                item {
                    Panel("${t.str("name")} resume") {
                        if (t.str("summary").isNotBlank()) Text(t.str("summary"))
                        t.objects("skills").forEach { s -> Labeled(s.str("category"), s.texts("items").joinToString(", ")) }
                        t.objects("experience").forEach { x -> Entry(x.str("title"), listOf(x.str("company"), listOf(x.str("start"), x.str("end")).filter { it.isNotBlank() }.joinToString(" to ")), x.texts("bullets")) }
                        t.objects("projects").forEach { x ->
                            Entry(x.str("name"), listOf(x.str("date")), x.texts("bullets"))
                            if (x.texts("links").isNotEmpty()) FlowRow { x.texts("links").forEach { u -> Plain(if ("github.com" in u) "GitHub" else "Live site") { app.browse(u) } } }
                        }
                    }
                }
            }
            if (me.objects("education").isNotEmpty()) item { Panel("Education") { me.objects("education").forEach { Entry(it.str("degree"), listOf(it.str("institution"), it.str("grade")), emptyList()) } } }
            if (me.texts("publications").isNotEmpty()) item { Panel("Publications") { me.texts("publications").forEach { Text(it) } } }
            item { Quiet("Edit experience, projects and publications on your computer.") }
        }
    }

    picked?.let { uri ->
        val tracks = state.value?.profile?.objects("tracks").orEmpty().map { it.str("name") }
        NameResume(tracks, { picked = null }) { track ->
            picked = null
            app.run {
                val (name, data) = withContext(Dispatchers.IO) {
                    val meta = runCatching { context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0).orEmpty() to c.getLong(1) else null } }.getOrNull()
                    if ((meta?.second ?: 0) > 5 * 1024 * 1024) throw ApiException("The file is larger than 5 MB")
                    val bytes = try { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } } catch (_: Exception) { null } ?: throw ApiException("The file couldn’t be opened")
                    (meta?.first ?: "resume.pdf") to bytes
                }
                imported = app.api.importResume(name, data, track)
            }
        }
    }
    imported?.let { r ->
        AlertDialog({ imported = null }, containerColor = Color.White, title = { Text("Save what was read?") }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                r.profile.objects("tracks").forEach { t -> Text("${t.str("name")}: ${t.objects("experience").size} jobs, ${t.objects("projects").size} projects, ${t.objects("skills").size} skill groups") }
                r.warnings.forEach { Quiet(it) }
                Text("Read the profile once it’s saved, then confirm it.")
            }
        }, confirmButton = { Plain("Save") { imported = null; app.run("Profile saved") { app.api.send<ProfileOut>("PUT", "/profile", r.profile) } } }, dismissButton = { Plain("Discard") { imported = null } })
    }
    if (confirming) AlertDialog({ confirming = false }, containerColor = Color.White, title = { Text("Is every line true?") }, text = { Text("Resumes and form answers will be built from this profile and sent to employers in your name. Your first search starts once you confirm.") },
        confirmButton = {
            Plain("Yes, every line is true") {
                confirming = false
                app.run("Profile confirmed") {
                    app.api.call<ProfileOut>("POST", "/profile/confirm")
                    if (app.api.get<List<SearchRun>>("/searches").isEmpty()) app.watch(app.api.send<TaskRef>("POST", "/commands", buildJsonObject { put("text", "RUN") }).taskId)
                }
            }
        }, dismissButton = { Plain("Keep checking") { confirming = false } })
}

@Composable private fun Entry(title: String, details: List<String>, points: List<String>) = Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    HorizontalDivider(Modifier.padding(bottom = 6.dp), color = Ink.line)
    Text(title, style = MaterialTheme.typography.titleMedium); details.filter { it.isNotBlank() }.joinToString(", ").ifBlank { null }?.let { Quiet(it) }
    points.forEach { Row { Text("•", Modifier.padding(end = 8.dp)); Text(it) } }
}

@Composable private fun NameResume(tracks: List<String>, onClose: () -> Unit, onPick: (String) -> Unit) {
    var name by rememberSaveable { mutableStateOf("") }
    val same = tracks.find { it.equals(name.trim(), true) }
    AlertDialog(onClose, containerColor = Color.White, title = { Text("What kind of resume is it?") }, text = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(name, { name = it.take(40) }, Modifier.fillMaxWidth(), label = { Text("Name") }, placeholder = { Text("ML, Software, Data") }, singleLine = true)
            Quiet(if (same != null) "This replaces your current $same resume." else if (tracks.isEmpty()) "You can add more than one." else "A new name adds another resume. Use ${tracks.joinToString(" or ")} to replace one.")
        }
    }, confirmButton = { Plain("Read it", name.isNotBlank()) { onPick(same ?: name.trim()) } }, dismissButton = { Plain("Cancel") { onClose() } })
}

@Composable fun Preferences(back: () -> Unit) {
    val app = LocalApp.current
    val state = load { app.api.get<ProfileOut>("/profile") }
    Screen("What you’re looking for", back) { p -> Page(state, p) { d -> item { PreferencesForm(d.profile, back) } } }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable private fun PreferencesForm(me: JsonObject, back: () -> Unit) {
    val app = LocalApp.current
    val wants = me.obj("preferences"); val pay = me.obj("compensation"); val notice = me.obj("notice"); val move = me.obj("relocation")
    var roles by rememberSaveable { mutableStateOf(wants.texts("target_roles").joinToString(", ")) }
    var cities by rememberSaveable { mutableStateOf(wants.texts("cities").joinToString(", ")) }
    var modes by rememberSaveable { mutableStateOf(wants.texts("work_modes")) }
    var months by rememberSaveable { mutableStateOf(number(me.num("total_experience_months"))) }
    var fresher by rememberSaveable { mutableStateOf(pay.flag("is_fresher")) }
    var current by rememberSaveable { mutableStateOf(number(pay.num("current_lpa"))) }
    var expected by rememberSaveable { mutableStateOf(number(pay.num("expected_lpa"))) }
    var days by rememberSaveable { mutableStateOf(number(notice.num("days"))) }
    var willing by rememberSaveable { mutableStateOf(move.flag("willing")) }
    val bad = list(roles).size > 3 || listOf(months, days).any { it.isNotBlank() && it.toIntOrNull() == null } || listOf(current, expected).any { it.isNotBlank() && it.toDoubleOrNull() == null }
    fun whole(t: String): JsonElement = t.toIntOrNull()?.let { JsonPrimitive(it) } ?: JsonNull
    fun money(t: String): JsonElement = t.toDoubleOrNull()?.let { JsonPrimitive(it) } ?: JsonNull
    fun yes(b: Boolean?): JsonElement = b?.let { JsonPrimitive(it) } ?: JsonNull

    Panel {
        OutlinedTextField(roles, { roles = it }, Modifier.fillMaxWidth(), label = { Text("Target roles") }, supportingText = { Text("Up to 3, separated by commas") }, isError = list(roles).size > 3)
        OutlinedTextField(cities, { cities = it }, Modifier.fillMaxWidth(), label = { Text("Cities") }, supportingText = { Text("Separated by commas") })
        Text("Work modes", style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { listOf("remote" to "Remote", "hybrid" to "Hybrid", "office" to "Office").forEach { (k, l) -> FilterChip(k in modes, { modes = if (k in modes) modes - k else modes + k }, { Text(l) }) } }
        Amount("Total experience, in months", months) { months = it }
        Choice("Are you a fresher, with no current CTC?", fresher) { fresher = it }
        if (fresher != true) Amount("Current CTC, in LPA", current) { current = it }
        Amount("Expected CTC, in LPA", expected) { expected = it }
        Amount("Notice period, in days", days) { days = it }
        Choice("Ready to relocate?", willing) { willing = it }
        Quiet("After a change, confirm your profile again.")
        Primary("Save", Modifier.fillMaxWidth(), !bad && !app.working) {
            app.run("Saved. Confirm your profile again") {
                // Read it again first, so an edit made on the computer meanwhile isn't undone.
                val now = app.api.get<ProfileOut>("/profile").profile
                app.api.send<ProfileOut>("PUT", "/profile", now.with(
                    "preferences" to now.obj("preferences").with("target_roles" to strings(list(roles)), "cities" to strings(list(cities)), "work_modes" to strings(modes)), "total_experience_months" to whole(months),
                    "compensation" to now.obj("compensation").with("is_fresher" to yes(fresher), "current_lpa" to if (fresher == true) JsonNull else money(current), "expected_lpa" to money(expected)),
                    "notice" to now.obj("notice").with("days" to whole(days)), "relocation" to now.obj("relocation").with("willing" to yes(willing)),
                ))
                back()
            }
        }
    }
}
@Composable private fun Amount(label: String, value: String, onChange: (String) -> Unit) = OutlinedTextField(value, { v -> onChange(v.filter { it.isDigit() || it == '.' }.take(6)) }, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
@Composable private fun Choice(label: String, value: Boolean?, onChange: (Boolean) -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(label, style = MaterialTheme.typography.titleSmall)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { FilterChip(value == true, { onChange(true) }, { Text("Yes") }); FilterChip(value == false, { onChange(false) }, { Text("No") }) }
}
