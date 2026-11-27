package com.pantheon.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pantheon.app.data.PassageDto
import com.pantheon.app.theme.JakartaFont
import com.pantheon.app.theme.LocalPantheonColors
import com.pantheon.app.theme.NewsreaderFont

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CitationsSheet(
    speakerName: String,
    passages: List<PassageDto>,
    onDismiss: () -> Unit,
) {
    val colors = LocalPantheonColors.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = colors.elevated,
        contentColor = colors.ink,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
        ) {
            Text(
                text = "Primary sources",
                fontFamily = NewsreaderFont,
                fontSize = 21.sp,
                color = colors.ink,
            )
            Text(
                text = "Passages drawn solely from $speakerName’s library",
                fontFamily = JakartaFont,
                fontSize = 12.sp,
                color = colors.muted,
                modifier = Modifier.padding(top = 2.dp, bottom = 14.dp),
            )
            HorizontalDivider(color = colors.rule)
            Spacer(Modifier.height(12.dp))

            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                items(passages) { psg ->
                    Row(modifier = Modifier.fillMaxWidth()) {
                        Box(
                            modifier = Modifier
                                .width(2.dp)
                                .height(64.dp)
                                .background(colors.slateInk),
                        )
                        Spacer(Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (psg.section.isNotBlank()) "${psg.work} — ${psg.section}" else psg.work,
                                fontFamily = JakartaFont,
                                fontWeight = FontWeight.Medium,
                                fontSize = 12.sp,
                                color = colors.brass,
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(
                                text = "“${psg.text.trim()}”",
                                fontFamily = NewsreaderFont,
                                fontSize = 15.sp,
                                lineHeight = 22.sp,
                                color = colors.ink.copy(alpha = 0.9f),
                            )
                        }
                    }
                }
            }
        }
    }
}
