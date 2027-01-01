package com.jobhunt.app.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jobhunt.app.R

/** The same values as frontend/src/theme/jobhunt.ts. */
object Ink {
    val ivory = Color(0xFFFAF7F0); val sand = Color(0xFFF4EFE5); val line = Color(0xFFE4DED3); val control = Color(0xFF958D83)
    val charcoal = Color(0xFF26221F); val grey = Color(0xFF655E57); val burgundy = Color(0xFF7A1F2E); val burgundyWash = Color(0xFFF6EAE9)
    val green = Color(0xFF2F6B43); val greenWash = Color(0xFFE6F0E6); val amber = Color(0xFF875508); val amberWash = Color(0xFFFAEFD6)
    val red = Color(0xFFA3271F); val redWash = Color(0xFFFBE7E3); val slate = Color(0xFF3F5B73); val slateWash = Color(0xFFE8EEF3)
}

private val sans = FontFamily(Font(R.font.sans_400, FontWeight.Normal), Font(R.font.sans_600, FontWeight.SemiBold))
private val serif = FontFamily(Font(R.font.serif_600, FontWeight.SemiBold))

private val colors = lightColorScheme(
    primary = Ink.burgundy, onPrimary = Color.White, primaryContainer = Ink.burgundyWash, onPrimaryContainer = Ink.burgundy,
    secondary = Ink.grey, onSecondary = Color.White, secondaryContainer = Ink.burgundyWash, onSecondaryContainer = Ink.burgundy,
    background = Ink.ivory, onBackground = Ink.charcoal, surface = Ink.ivory, onSurface = Ink.charcoal, surfaceVariant = Ink.sand, onSurfaceVariant = Ink.grey,
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color.White, surfaceContainer = Color.White, surfaceContainerHigh = Color.White, surfaceContainerHighest = Ink.sand,
    outline = Ink.control, outlineVariant = Ink.line, error = Ink.red, onError = Color.White, errorContainer = Ink.redWash, onErrorContainer = Ink.red,
    surfaceTint = Color.Transparent, inverseSurface = Ink.charcoal, inverseOnSurface = Ink.ivory,
)

private fun head(size: Int, line: Int) = TextStyle(fontFamily = serif, fontWeight = FontWeight.SemiBold, fontSize = size.sp, lineHeight = line.sp)
private fun body(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) = TextStyle(fontFamily = sans, fontWeight = weight, fontSize = size.sp, lineHeight = line.sp)
private val type = Typography(
    displaySmall = head(34, 40), headlineLarge = head(28, 34), headlineMedium = head(26, 32), headlineSmall = head(22, 28),
    titleLarge = head(20, 26), titleMedium = body(17, 23, FontWeight.SemiBold), titleSmall = body(15, 20, FontWeight.SemiBold),
    bodyLarge = body(17, 25), bodyMedium = body(16, 23), bodySmall = body(14, 20),
    labelLarge = body(16, 20, FontWeight.SemiBold), labelMedium = body(13, 17, FontWeight.SemiBold), labelSmall = body(12, 16, FontWeight.SemiBold),
)

@Composable fun JobHuntTheme(content: @Composable () -> Unit) = MaterialTheme(
    colors, Shapes(RoundedCornerShape(4.dp), RoundedCornerShape(6.dp), RoundedCornerShape(8.dp), RoundedCornerShape(10.dp), RoundedCornerShape(12.dp)), type, content,
)
