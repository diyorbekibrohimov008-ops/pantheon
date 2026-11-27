package com.pantheon.app.theme

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/**
 * Signature Pantheon antique-brass horizon lightbar sweeping quietly across
 * the top edge of the window whenever dark/light mode changes.
 */
@Composable
fun ThemeHorizonLightbar(
    triggerKey: Int,
    modifier: Modifier = Modifier,
) {
    val colors = LocalPantheonColors.current
    val progress = remember { Animatable(1f) }

    LaunchedEffect(triggerKey) {
        if (triggerKey > 0) {
            progress.snapTo(0f)
            progress.animateTo(
                targetValue = 1f,
                animationSpec = tween(
                    durationMillis = 480,
                    easing = CubicBezierEasing(0.22f, 1f, 0.36f, 1f),
                ),
            )
        }
    }

    val p = progress.value
    if (p < 0.995f && triggerKey > 0) {
        val alpha = when {
            p < 0.2f -> p / 0.2f
            p > 0.8f -> (1f - p) / 0.2f
            else -> 1f
        }.coerceIn(0f, 1f)

        Canvas(
            modifier = modifier
                .fillMaxWidth()
                .height(3.dp),
        ) {
            val w = size.width
            val startX = -w + (2f * w * p)
            drawRect(
                brush = Brush.horizontalGradient(
                    colors = listOf(
                        Color.Transparent,
                        colors.brass.copy(alpha = alpha),
                        colors.brassHover.copy(alpha = alpha),
                        Color.Transparent,
                    ),
                    startX = startX,
                    endX = startX + w,
                ),
                topLeft = Offset.Zero,
                size = Size(w, size.height),
            )
        }
    }
}
