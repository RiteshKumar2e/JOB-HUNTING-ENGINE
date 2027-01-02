package com.jobhunt.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

@Serializable data class Part(val points: Double = 0.0, val max: Double = 0.0, val why: String = "", val matched: List<String> = emptyList(), val missing: List<String> = emptyList())
@Serializable data class Breakdown(val parts: Map<String, Part> = emptyMap(), val scam: List<String> = emptyList(), val why: String = "", val gap: String = "")

@Serializable data class Job(
    val id: Int, val number: Int? = null, val source: String = "", val company: String = "", val title: String = "", val location: String = "",
    @SerialName("work_mode") val workMode: String? = null, val salary: String? = null, @SerialName("posted_at") val postedAt: String? = null,
    val url: String = "", val route: String = "", val shortlisted: Boolean = false, val score: Double = 0.0, val breakdown: Breakdown = Breakdown(),
    val flags: List<String> = emptyList(), @SerialName("application_id") val applicationId: Int? = null,
    @SerialName("application_status") val applicationStatus: String? = null, val description: String = "", val resumes: List<ResumeMeta> = emptyList(),
) {
    /** Resumes and answers exist, so there is an application to open. */
    val started get() = applicationId != null && applicationStatus !in setOf(null, "DISCOVERED", "SHORTLISTED", "CLOSED")
}
@Serializable data class JobPage(val total: Int = 0, val jobs: List<Job> = emptyList())
@Serializable data class ResumeMeta(val id: Int, val version: Int = 1, val filename: String = "")

@Serializable data class Field(val label: String = "", val type: String = "", val required: Boolean = false, val options: List<String> = emptyList(), val value: String = "", val status: String = "", val why: String = "")
@Serializable data class CardRow(val label: String = "", val value: String = "", @SerialName("left_for_you") val leftForYou: Boolean = false, val problem: String = "")
@Serializable data class Card(val rows: List<CardRow> = emptyList())
@Serializable data class Event(val at: String = "", @SerialName("to_status") val status: String = "", val note: String = "")
@Serializable data class Application(
    val id: Int, @SerialName("job_id") val jobId: Int = 0, val status: String = "", @SerialName("resume_id") val resumeId: Int? = null,
    @SerialName("resume_filename") val resumeName: String? = null, val fields: List<Field> = emptyList(), val company: String = "", val title: String = "",
    val location: String = "", val url: String = "", val route: String = "", @SerialName("applied_at") val appliedAt: String? = null,
    @SerialName("follow_up_at") val followUpAt: String? = null, @SerialName("follow_up_done") val followUpDone: Boolean = false, val notes: String = "",
    val confirmation: String? = null, val review: Card? = null, val events: List<Event> = emptyList(), val moves: List<String> = emptyList(),
)
@Serializable data class Brief(val id: Int, val company: String = "", val title: String = "", val status: String = "", @SerialName("follow_up_at") val followUpAt: String? = null)
@Serializable data class Tracker(
    @SerialName("applied_this_week") val appliedThisWeek: List<Brief> = emptyList(), @SerialName("follow_ups_due") val followUpsDue: List<Brief> = emptyList(),
    @SerialName("replies_waiting") val repliesWaiting: List<Brief> = emptyList(), val interviews: List<Brief> = emptyList(),
)
@Serializable data class Totals(val jobs: Int = 0, @SerialName("high_match") val highMatch: Int = 0, val submitted: Int = 0)
@Serializable data class Check(val label: String, val done: Boolean = false, val blocking: Boolean = false)
@Serializable data class Setup(val confirmed: Boolean = false, val checklist: List<Check> = emptyList())
@Serializable data class SearchRun(@SerialName("started_at") val startedAt: String = "")
@Serializable data class Dashboard(
    val totals: Totals = Totals(), @SerialName("new_today") val newToday: Int = 0, @SerialName("last_search") val lastSearch: SearchRun? = null,
    @SerialName("top_jobs") val topJobs: List<Job> = emptyList(), @SerialName("needs_you") val needsYou: List<Brief> = emptyList(), val tracker: Tracker = Tracker(),
    val setup: Setup = Setup(), @SerialName("prepared_today") val preparedToday: Int = 0, @SerialName("daily_limit") val dailyLimit: Int = 0,
)
@Serializable data class DailyResult(val new: Int = 0, val prepared: List<String> = emptyList(), val filled: List<String> = emptyList(), val problems: List<String> = emptyList())
@Serializable data class DailyRun(val status: String = "", @SerialName("started_at") val startedAt: String = "", val error: String? = null, val result: DailyResult? = null)
@Serializable data class Daily(val on: Boolean = false, val ready: Boolean = false, @SerialName("next_at") val nextAt: String? = null, val last: DailyRun? = null)
@Serializable data class Session(val ok: Boolean = false)
@Serializable data class LogLine(val message: String = "")
@Serializable data class Task(val id: Int, val command: String = "", val status: String = "", val log: List<LogLine> = emptyList(), val error: String? = null)
@Serializable data class TaskRef(@SerialName("task_id") val taskId: Int? = null)
@Serializable data class PackItem(val label: String = "", val text: String = "", val status: String = "")
@Serializable data class PastePack(val items: List<PackItem> = emptyList())
/** The profile stays raw JSON so that saving from the phone never drops something only the computer edits. */
@Serializable data class ProfileOut(val profile: JsonObject, @SerialName("confirmed_at") val confirmedAt: String? = null, val checklist: List<Check> = emptyList())
@Serializable data class Imported(val profile: JsonObject, val warnings: List<String> = emptyList())
@Serializable data class Problem(val message: String = "", val code: String = "")
typealias Draft = Map<String, JsonElement>
