package com.pantheon.app.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.pantheon.app.theme.LocalPantheonColors

/**
 * Pixel-faithful Compose Canvas version of Pantheon's classical pediment emblem.
 */
@Composable
fun PantheonLogo(
    size: Dp = 28.dp,
    modifier: Modifier = Modifier,
) {
    val colors = LocalPantheonColors.current
    Canvas(modifier = modifier.size(size)) {
        val s = this.size.width / 64f
        drawRoundRect(
            color = colors.elevated,
            topLeft = Offset(3f * s, 3f * s),
            size = Size(58f * s, 58f * s),
            cornerRadius = CornerRadius(12f * s, 12f * s),
        )
        drawRoundRect(
            color = colors.brass.copy(alpha = 0.82f),
            topLeft = Offset(3f * s, 3f * s),
            size = Size(58f * s, 58f * s),
            cornerRadius = CornerRadius(12f * s, 12f * s),
            style = Stroke(width = 2.5f * s),
        )
        val pediment = Path().apply {
            moveTo(14f * s, 25f * s)
            lineTo(32f * s, 14f * s)
            lineTo(50f * s, 25f * s)
            close()
        }
        drawPath(
            path = pediment,
            color = colors.brass,
            style = Stroke(width = 2.8f * s, join = StrokeJoin.Round),
        )
        drawLine(
            color = colors.brass,
            start = Offset(16f * s, 29f * s),
            end = Offset(48f * s, 29f * s),
            strokeWidth = 2.2f * s,
        )
        val colStroke = 3.2f * s
        for (x in listOf(21f, 32f, 43f)) {
            drawLine(
                color = colors.ink,
                start = Offset(x * s, 29f * s),
                end = Offset(x * s, 47f * s),
                strokeWidth = colStroke,
                cap = StrokeCap.Round,
            )
        }
        drawLine(
            color = colors.brass,
            start = Offset(15f * s, 49f * s),
            end = Offset(49f * s, 49f * s),
            strokeWidth = 2.8f * s,
            cap = StrokeCap.Round,
        )
    }
}
