package com.jobhunt.app.data

import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private fun local(iso: String?): LocalDate? = iso?.let { s ->
    runCatching { OffsetDateTime.parse(s).atZoneSameInstant(ZoneId.systemDefault()).toLocalDate() }.getOrNull()
        ?: runCatching { Instant.parse(s).atZone(ZoneId.systemDefault()).toLocalDate() }.getOrNull() ?: runCatching { LocalDate.parse(s.take(10)) }.getOrNull()
}

fun day(iso: String?, today: LocalDate = LocalDate.now()): String {
    val d = local(iso) ?: return ""
    return d.format(DateTimeFormatter.ofPattern(if (d.year == today.year) "d MMM" else "d MMM yyyy", Locale.ENGLISH))
}

/** "2 Jan, 8:00 am" */
fun moment(iso: String?): String = runCatching { OffsetDateTime.parse(iso).atZoneSameInstant(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("d MMM, h:mm a", Locale.ENGLISH)).replace("AM", "am").replace("PM", "pm") }.getOrDefault("")

fun posted(iso: String?, today: LocalDate = LocalDate.now()): String {
    val d = local(iso) ?: return "Date not stated"
    return when (val n = today.toEpochDay() - d.toEpochDay()) { in Long.MIN_VALUE..0 -> "Posted today"; 1L -> "Posted yesterday"; else -> "Posted $n days ago" }
}

/** "READY FOR REVIEW" reads as "Ready for review". */
fun words(status: String) = if (status == "BY_HAND" || status == "APPLY BY HAND") "Apply by hand" else status.replace('_', ' ').lowercase().replaceFirstChar { it.uppercase() }

fun number(value: Double?): String = value?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() }.orEmpty()
fun list(text: String) = text.split(',').map { it.trim() }.filter { it.isNotEmpty() }
