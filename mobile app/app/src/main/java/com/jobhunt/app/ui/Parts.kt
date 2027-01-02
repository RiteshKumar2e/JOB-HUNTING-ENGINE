package com.jobhunt.app.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.jobhunt.app.R
import com.jobhunt.app.data.ApiException
import com.jobhunt.app.data.Job
import com.jobhunt.app.data.posted
import com.jobhunt.app.data.words
import kotlinx.coroutines.CancellationException
import kotlin.math.roundToInt

/** Something read from the computer. It keeps showing the last value while it is read again. */
class Loaded<T> {
    var value by mutableStateOf<T?>(null); var error by mutableStateOf<ApiException?>(null); var busy by mutableStateOf(true)
    internal var turn by mutableIntStateOf(0)
    fun reload() { turn++ }
}

@Composable fun <T> load(vararg keys: Any?, read: suspend () -> T): Loaded<T> {
    val state = remember(*keys) { Loaded<T>() }
    LaunchedEffect(state, state.turn, LocalApp.current.changes) {
        state.busy = true
        try { state.value = read(); state.error = null }
        catch (e: CancellationException) { throw e }
        catch (e: ApiException) { state.error = e }
        catch (_: Exception) { state.error = ApiException("The reply wasn’t understood. Update the app and the backend to the same version.") }
        state.busy = false
    }
    return state
}

@Composable fun Glyph(@DrawableRes id: Int, label: String? = null, tint: Color = Ink.charcoal, size: Int = 22) = Icon(painterResource(id), label, Modifier.size(size.dp), tint)

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun Screen(title: String, onBack: (() -> Unit)? = null, actions: @Composable RowScope.() -> Unit = {}, body: @Composable (PaddingValues) -> Unit) = Scaffold(
    topBar = {
        TopAppBar({ Text(title, style = MaterialTheme.typography.headlineSmall, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() }) },
            navigationIcon = { if (onBack != null) IconButton(onBack) { Glyph(R.drawable.ic_arrow_left, "Back") } }, actions = actions,
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Ink.ivory, scrolledContainerColor = Ink.ivory))
    }, containerColor = Ink.ivory, contentWindowInsets = WindowInsets(0), content = body,
)

/** A scrolling page that can be pulled down to read again, and says so when it can't be read. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun <T> Page(state: Loaded<T>, padding: PaddingValues, content: LazyListScope.(T) -> Unit) {
    val v = state.value
    PullToRefreshBox(state.busy && v != null, state::reload, Modifier.padding(padding).fillMaxSize().imePadding()) {
        when {
            v != null -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 28.dp), verticalArrangement = Arrangement.spacedBy(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                state.error?.let { item { Notice(it.message.orEmpty(), Ink.red, Ink.redWash) } }
                content(v)
            }
            state.error != null -> Column(Modifier.align(Alignment.Center).padding(32.dp).widthIn(max = 420.dp), Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally) {
                Text(state.error!!.message.orEmpty(), style = MaterialTheme.typography.bodyLarge)
                Button(state::reload) { Text("Try again") }
            }
            else -> CircularProgressIndicator(Modifier.align(Alignment.Center))
        }
    }
}

@Composable fun Panel(title: String? = null, modifier: Modifier = Modifier, action: @Composable (() -> Unit)? = null, flush: Boolean = false, content: @Composable ColumnScope.() -> Unit) = Surface(
    modifier.widthIn(max = 720.dp).fillMaxWidth(), RoundedCornerShape(8.dp), Color.White, border = BorderStroke(1.dp, Ink.line)) {
    Column {
        if (title != null) {
            Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(start = 16.dp, end = 8.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Text(title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge); action?.invoke()
            }
            HorizontalDivider(color = Ink.line)
        }
        Column(Modifier.padding(if (flush) 0.dp else 16.dp), Arrangement.spacedBy(if (flush) 0.dp else 12.dp), content = content)
    }
}

@Composable fun Notice(text: String, ink: Color = Ink.amber, wash: Color = Ink.amberWash, action: @Composable (() -> Unit)? = null) = Column(
    Modifier.widthIn(max = 720.dp).fillMaxWidth().background(wash, RoundedCornerShape(8.dp)).padding(14.dp), Arrangement.spacedBy(8.dp)) { Text(text, color = ink); action?.invoke() }

@Composable fun Quiet(text: String, modifier: Modifier = Modifier) = Text(text, modifier, Ink.grey, style = MaterialTheme.typography.bodySmall)
@Composable fun Labeled(label: String, value: String) { if (value.isNotBlank()) Column { Quiet(label); Text(value) } }

@Composable fun Tag(text: String, ink: Color = Ink.grey, wash: Color = Ink.sand) = Text(text, Modifier.background(wash, RoundedCornerShape(4.dp)).padding(7.dp, 3.dp), ink, style = MaterialTheme.typography.labelMedium)

@Composable fun Status(status: String) = when (status) {
    "NEEDS YOU", "READY FOR REVIEW", "STRETCH", "APPLY BY HAND" -> Tag(words(status), Ink.amber, Ink.amberWash)
    "INTERVIEW", "OFFER", "READY", "SUBMITTED" -> Tag(words(status), Ink.green, Ink.greenWash)
    "REJECTED", "SCAM RISK" -> Tag(words(status), Ink.red, Ink.redWash)
    "PREPARED", "UNDER REVIEW", "ASSESSMENT" -> Tag(words(status), Ink.slate, Ink.slateWash)
    else -> Tag(words(status))
}

@Composable fun Primary(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) = Button(onClick, modifier.heightIn(min = 48.dp), enabled, RoundedCornerShape(6.dp)) { Text(text) }
@Composable fun Secondary(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) = OutlinedButton(onClick, modifier.heightIn(min = 48.dp), enabled, RoundedCornerShape(6.dp), border = BorderStroke(1.dp, Ink.control)) { Text(text, color = if (enabled) Ink.charcoal else Ink.grey) }
@Composable fun Plain(text: String, enabled: Boolean = true, onClick: () -> Unit) = TextButton(onClick, Modifier.heightIn(min = 48.dp), enabled) { Text(text) }

@Composable fun Line(onClick: (() -> Unit)? = null, content: @Composable RowScope.() -> Unit) = Row(
    Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).heightIn(min = 56.dp).padding(16.dp, 12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically, content)

fun scoreInk(score: Double) = if (score >= 70) Ink.green else if (score >= 50) Ink.amber else Ink.grey

@OptIn(ExperimentalLayoutApi::class)
@Composable fun JobLine(j: Job, last: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(16.dp, 14.dp), Arrangement.spacedBy(14.dp)) {
        Column(Modifier.widthIn(min = 38.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text("${j.score.roundToInt()}", color = scoreInk(j.score), style = MaterialTheme.typography.headlineSmall)
            Text("match", color = Ink.grey, style = MaterialTheme.typography.labelSmall)
        }
        Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
            Text((j.number?.let { "$it. " } ?: "") + j.title, style = MaterialTheme.typography.titleMedium)
            Text(listOf(j.company, j.location).filter { it.isNotBlank() }.joinToString(", "), style = MaterialTheme.typography.bodySmall)
            Quiet(posted(j.postedAt) + if (j.breakdown.gap.isNotBlank()) ". Missing ${j.breakdown.gap}" else "")
            val tags = (if (j.started) listOf(j.applicationStatus!!) else emptyList()) + j.flags
            if (tags.isNotEmpty()) FlowRow(Modifier.padding(top = 4.dp), Arrangement.spacedBy(6.dp), Arrangement.spacedBy(6.dp)) { tags.distinct().forEach { Status(it) } }
        }
        if (j.shortlisted) Glyph(R.drawable.ic_bookmark_check, "Shortlisted", Ink.burgundy, 20)
    }
    if (!last) HorizontalDivider(color = Ink.line)
}

@Composable fun Logo(size: Int = 30) = Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
    Icon(painterResource(R.drawable.mark), null, Modifier.size(size.dp), Color.Unspecified)
    Text("JobHunt", style = MaterialTheme.typography.headlineSmall)
}
@Composable fun Gap(dp: Int) = Spacer(Modifier.size(dp.dp))
@Composable fun Centered(content: @Composable () -> Unit) = Box(Modifier.fillMaxSize(), Alignment.Center) { content() }
