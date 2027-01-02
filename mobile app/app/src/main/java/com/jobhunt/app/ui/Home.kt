package com.jobhunt.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.jobhunt.app.R
import com.jobhunt.app.data.Api
import com.jobhunt.app.data.Brief
import com.jobhunt.app.data.Connection
import com.jobhunt.app.data.Daily
import com.jobhunt.app.data.Dashboard
import com.jobhunt.app.data.day
import com.jobhunt.app.data.moment

private val TABS = listOf(Triple("overview", "Overview", R.drawable.ic_layout_dashboard), Triple("jobs", "Jobs", R.drawable.ic_briefcase), Triple("applications", "Applications", R.drawable.ic_clipboard_list), Triple("profile", "Profile", R.drawable.ic_user_round))

@Composable fun Home(connection: Connection, shared: String?, onShared: () -> Unit, onDisconnect: () -> Unit) {
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    val app = remember(connection) { AppState(Api(connection), context, scope) }
    val nav = rememberNavController()
    val route = nav.currentBackStackEntryAsState().value?.destination?.route
    val go: (String) -> Unit = { nav.navigate(it) { launchSingleTop = true } }
    val back: () -> Unit = { nav.popBackStack() }
    val tab: (String) -> Unit = { nav.navigate(it) { popUpTo(nav.graph.findStartDestination().id) { saveState = true }; launchSingleTop = true; restoreState = true } }
    LaunchedEffect(app) { app.resume() }
    LaunchedEffect(shared, route != null) { if (shared != null && route != null) nav.navigate("add") { launchSingleTop = true } }

    CompositionLocalProvider(LocalApp provides app) {
        Scaffold(
            Modifier.background(Ink.ivory).statusBarsPadding(), containerColor = Ink.ivory, snackbarHost = { SnackbarHost(app.snackbar) },
            bottomBar = {
                Column(Modifier.background(Color.White)) {
                    app.task?.let { t ->
                        HorizontalDivider(color = Ink.line)
                        Row(Modifier.fillMaxWidth().background(Ink.burgundyWash).padding(start = 16.dp, end = 4.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                            Text(t.log.lastOrNull()?.message ?: "Starting", Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall)
                            Plain("Stop", !app.working) { app.stop() }
                        }
                    }
                    HorizontalDivider(color = Ink.line)
                    NavigationBar(containerColor = Color.White, tonalElevation = 0.dp) {
                        TABS.forEach { (path, label, icon) -> NavigationBarItem(route == path, { tab(path) }, { Glyph(icon, tint = if (route == path) Ink.burgundy else Ink.grey) }, label = { Text(label, style = MaterialTheme.typography.labelMedium, maxLines = 1) }) }
                    }
                }
            },
        ) { p ->
            NavHost(nav, "overview", Modifier.padding(p).consumeWindowInsets(p)) {
                composable("overview") { Overview(go, tab) }
                composable("jobs") { Jobs(go) }
                composable("applications") { Applications(go) }
                composable("profile") { Profile(go) }
                composable("preferences") { Preferences(back) }
                composable("settings") { Settings(connection, back, onDisconnect) }
                composable("add") { AddJob(shared, onShared, back) { id -> nav.popBackStack(); go("job/$id") } }
                val id = listOf(navArgument("id") { type = NavType.IntType })
                composable("job/{id}", id) { JobDetail(it.arguments!!.getInt("id"), go, back) }
                composable("application/{id}", id) { ApplicationDetail(it.arguments!!.getInt("id"), go, back) }
            }
        }
    }
}

@Composable private fun Overview(go: (String) -> Unit, tab: (String) -> Unit) {
    val app = LocalApp.current
    val state = load { app.api.get<Dashboard>("/dashboard") }
    Screen("Overview", actions = { IconButton({ go("settings") }) { Glyph(R.drawable.ic_settings, "Settings") } }) { p ->
        Page(state, p) { d ->
            if (!d.setup.confirmed) item {
                val missing = d.setup.checklist.filter { it.blocking && !it.done }.map { it.label.lowercase() }
                Notice(if (missing.isEmpty()) "Read your profile and confirm it. Searching starts after that." else "Still needed before you can search: ${missing.joinToString(", ")}.") { Secondary("Open profile") { tab("profile") } }
            }
            item {
                Panel {
                    Row(Modifier.fillMaxWidth()) { Figure("New today", "${d.newToday}", Modifier.weight(1f)); Figure("Strong matches", "${d.totals.highMatch}", Modifier.weight(1f)) }
                    Row(Modifier.fillMaxWidth()) { Figure("Prepared today", "${d.preparedToday} of ${d.dailyLimit}", Modifier.weight(1f)); Figure("Applied", "${d.totals.submitted}", Modifier.weight(1f)) }
                    Primary("Find new jobs", Modifier.fillMaxWidth(), d.setup.confirmed && app.task == null && !app.working) { app.search() }
                    Quiet(d.lastSearch?.let { "Last search ${day(it.startedAt)}" } ?: "No search yet")
                }
            }
            item { DailyPanel() }
            briefs("Waiting for you", d.needsYou, go) { it.company }
            briefs("Follow up now", d.tracker.followUpsDue, go) { "${it.company}, due ${day(it.followUpAt)}" }
            briefs("Interviews", d.tracker.interviews, go) { it.company }
            item {
                Panel("Best matches", flush = true, action = { Plain("All jobs") { tab("jobs") } }) {
                    if (d.topJobs.isEmpty()) Quiet("Jobs scoring 60 or more appear here after a search.", Modifier.padding(16.dp))
                    d.topJobs.forEachIndexed { i, j -> JobLine(j, i == d.topJobs.lastIndex) { go("job/${j.id}") } }
                }
            }
        }
    }
}

/** What the computer does by itself each day. Left out when the computer runs a version without it. */
@Composable private fun DailyPanel() {
    val app = LocalApp.current
    val d = load { app.api.get<Daily>("/daily") }.value ?: return
    val last = d.last?.takeIf { it.status != "RUNNING" }
    Panel("Daily run", action = { Plain("Run now", d.ready && app.task == null && !app.working) { app.daily() } }) {
        Text(when { !d.on -> "Switched off on your computer."; !d.ready -> "Starts once you confirm your profile."; else -> "Next: ${moment(d.nextAt)}. It finds jobs, prepares the best ones and fills their forms. You press Submit on your computer." })
        last?.let { r -> Quiet("Last run ${moment(r.startedAt)}: " + (r.result?.let { "${it.new} new, ${it.prepared.size} prepared, ${it.filled.size} filled." } ?: "${r.error.orEmpty()}.")) }
        last?.result?.problems?.take(3)?.forEach { Quiet(it) }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.briefs(title: String, rows: List<Brief>, go: (String) -> Unit, detail: (Brief) -> String) {
    if (rows.isNotEmpty()) item(title) {
        Panel(title, flush = true) {
            rows.forEachIndexed { i, b ->
                Line({ go("application/${b.id}") }) { Column(Modifier.weight(1f)) { Text(b.title, style = MaterialTheme.typography.titleMedium); Quiet(detail(b)) }; Status(b.status) }
                if (i != rows.lastIndex) HorizontalDivider(color = Ink.line)
            }
        }
    }
}
@Composable private fun Figure(label: String, value: String, modifier: Modifier) = Column(modifier) { Text(value, style = MaterialTheme.typography.headlineLarge); Quiet(label) }

@Composable private fun Settings(connection: Connection, back: () -> Unit, onDisconnect: () -> Unit) = Screen("Settings", back) { p ->
    Column(Modifier.padding(p).padding(16.dp, 4.dp), Arrangement.spacedBy(16.dp)) {
        Panel("Connection") {
            Labeled("Computer", connection.url)
            Quiet("Your jobs, resumes and profile stay in your own database. This phone keeps only the address and its code.")
            Secondary("Disconnect this phone", onClick = onDisconnect)
        }
        Panel("About") { Labeled("Version", com.jobhunt.app.BuildConfig.VERSION_NAME); Quiet("Filling and submitting forms happens on your computer, where you can see the employer’s page.") }
    }
}
