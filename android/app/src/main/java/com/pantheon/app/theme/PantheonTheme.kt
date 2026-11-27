package com.pantheon.app.theme

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.pantheon.app.R

@Immutable
data class PantheonColors(
    val isDark: Boolean,
    val canvas: Color,
    val surface: Color,
    val elevated: Color,
    val rule: Color,
    val ink: Color,
    val muted: Color,
    val brass: Color,
    val brassHover: Color,
    val brassFg: Color,
    val slateInk: Color,
    val auraPrimary: Color,
    val auraSecondary: Color,
    val danger: Color,
    val success: Color,
)

// Exact Midnight Vellum palette from web/src/app/globals.css
val MidnightVellumColors = PantheonColors(
    isDark = true,
    canvas = Color(0xFF11151E),
    surface = Color(0xFF171C27),
    elevated = Color(0xFF1E2433),
    rule = Color(0xFF272F40),
    ink = Color(0xFFE8E3D8),
    muted = Color(0xFF98A1B0),
    brass = Color(0xFFC89D54),
    brassHover = Color(0xFFD6AC64),
    brassFg = Color(0xFF11151E),
    slateInk = Color(0xFF5389AD),
    auraPrimary = Color(0x1EC89D54),
    auraSecondary = Color(0x105389AD),
    danger = Color(0xFFDC4C46),
    success = Color(0xFF34D399),
)

// Exact Sunlit Archival Paper palette from web/src/app/globals.css
val SunlitPaperColors = PantheonColors(
    isDark = false,
    canvas = Color(0xFFF7F3EB),
    surface = Color(0xFFF0EADF),
    elevated = Color(0xFFFDFBF7),
    rule = Color(0xFFDDD3C2),
    ink = Color(0xFF1D222C),
    muted = Color(0xFF5F6673),
    brass = Color(0xFF9A6B20),
    brassHover = Color(0xFF7D5516),
    brassFg = Color(0xFFFDFBF7),
    slateInk = Color(0xFF295B7B),
    auraPrimary = Color(0x2EC89D54),
    auraSecondary = Color(0x28A4C4E0),
    danger = Color(0xFFB91C1C),
    success = Color(0xFF059669),
)

val NewsreaderFont = FontFamily(
    Font(R.font.newsreader_regular, FontWeight.Normal),
    Font(R.font.newsreader_medium, FontWeight.Medium),
)

val JakartaFont = FontFamily(
    Font(R.font.plus_jakarta_sans_regular, FontWeight.Normal),
    Font(R.font.plus_jakarta_sans_medium, FontWeight.Medium),
    Font(R.font.plus_jakarta_sans_semibold, FontWeight.SemiBold),
)

val LocalPantheonColors = staticCompositionLocalOf { MidnightVellumColors }

private val PantheonEasing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)

@Composable
fun PantheonTheme(
    darkTheme: Boolean,
    content: @Composable () -> Unit,
) {
    val target = if (darkTheme) MidnightVellumColors else SunlitPaperColors
    val animSpec = tween<Color>(durationMillis = 420, easing = PantheonEasing)

    val canvas by animateColorAsState(target.canvas, animSpec, label = "canvas")
    val surface by animateColorAsState(target.surface, animSpec, label = "surface")
    val elevated by animateColorAsState(target.elevated, animSpec, label = "elevated")
    val rule by animateColorAsState(target.rule, animSpec, label = "rule")
    val ink by animateColorAsState(target.ink, animSpec, label = "ink")
    val muted by animateColorAsState(target.muted, animSpec, label = "muted")
    val brass by animateColorAsState(target.brass, animSpec, label = "brass")
    val brassHover by animateColorAsState(target.brassHover, animSpec, label = "brassHover")
    val brassFg by animateColorAsState(target.brassFg, animSpec, label = "brassFg")
    val slateInk by animateColorAsState(target.slateInk, animSpec, label = "slateInk")

    val animated = PantheonColors(
        isDark = darkTheme,
        canvas = canvas,
        surface = surface,
        elevated = elevated,
        rule = rule,
        ink = ink,
        muted = muted,
        brass = brass,
        brassHover = brassHover,
        brassFg = brassFg,
        slateInk = slateInk,
        auraPrimary = target.auraPrimary,
        auraSecondary = target.auraSecondary,
        danger = target.danger,
        success = target.success,
    )

    val m3Scheme = if (darkTheme) {
        darkColorScheme(
            primary = brass,
            onPrimary = brassFg,
            background = canvas,
            onBackground = ink,
            surface = surface,
            onSurface = ink,
            surfaceVariant = elevated,
            onSurfaceVariant = muted,
            outline = rule,
            error = target.danger,
        )
    } else {
        lightColorScheme(
            primary = brass,
            onPrimary = brassFg,
            background = canvas,
            onBackground = ink,
            surface = surface,
            onSurface = ink,
            surfaceVariant = elevated,
            onSurfaceVariant = muted,
            outline = rule,
            error = target.danger,
        )
    }

    val typography = Typography(
        displaySmall = TextStyle(
            fontFamily = NewsreaderFont,
            fontWeight = FontWeight.Normal,
            fontSize = 28.sp,
            lineHeight = 36.sp,
            letterSpacing = (-0.3).sp,
        ),
        headlineMedium = TextStyle(
            fontFamily = NewsreaderFont,
            fontWeight = FontWeight.Normal,
            fontSize = 24.sp,
            lineHeight = 31.sp,
        ),
        headlineSmall = TextStyle(
            fontFamily = NewsreaderFont,
            fontWeight = FontWeight.Medium,
            fontSize = 20.sp,
            lineHeight = 27.sp,
        ),
        titleLarge = TextStyle(
            fontFamily = NewsreaderFont,
            fontWeight = FontWeight.Medium,
            fontSize = 19.sp,
            lineHeight = 25.sp,
        ),
        titleMedium = TextStyle(
            fontFamily = JakartaFont,
            fontWeight = FontWeight.Medium,
            fontSize = 15.sp,
            lineHeight = 21.sp,
        ),
        bodyLarge = TextStyle(
            fontFamily = JakartaFont,
            fontWeight = FontWeight.Normal,
            fontSize = 15.sp,
            lineHeight = 22.sp,
        ),
        bodyMedium = TextStyle(
            fontFamily = JakartaFont,
            fontWeight = FontWeight.Normal,
            fontSize = 13.5.sp,
            lineHeight = 20.sp,
        ),
        bodySmall = TextStyle(
            fontFamily = JakartaFont,
            fontWeight = FontWeight.Normal,
            fontSize = 12.sp,
            lineHeight = 16.sp,
        ),
        labelLarge = TextStyle(
            fontFamily = JakartaFont,
            fontWeight = FontWeight.Medium,
            fontSize = 13.sp,
            lineHeight = 18.sp,
        ),
        labelSmall = TextStyle(
            fontFamily = JakartaFont,
            fontWeight = FontWeight.Medium,
            fontSize = 11.sp,
            lineHeight = 14.sp,
        ),
    )

    CompositionLocalProvider(LocalPantheonColors provides animated) {
        MaterialTheme(
            colorScheme = m3Scheme,
            typography = typography,
            content = content,
        )
    }
}
