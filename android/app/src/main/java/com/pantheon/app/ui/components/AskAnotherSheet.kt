package com.pantheon.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pantheon.app.data.PersonaSummaryDto
import com.pantheon.app.theme.JakartaFont
import com.pantheon.app.theme.LocalPantheonColors
import com.pantheon.app.theme.NewsreaderFont

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MindPickerSheet(
    title: String,
    personas: List<PersonaSummaryDto>,
    selectedPersonaId: String?,
    showAutoRouteOption: Boolean,
    onSelect: (PersonaSummaryDto?) -> Unit,
    onDismiss: () -> Unit,
) {
    val colors = LocalPantheonColors.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var query by remember { mutableStateOf("") }

    val filtered = remember(personas, query) {
        val q = query.trim().lowercase()
        val ready = personas.filter { !it.byo || it.hasLibrary }
        if (q.isEmpty()) ready else ready.filter { p ->
            "${p.name} ${p.shortName} ${p.essence}".lowercase().contains(q)
        }
    }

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
                .padding(bottom = 24.dp),
        ) {
            Text(
                text = title,
                fontFamily = NewsreaderFont,
                fontSize = 21.sp,
                color = colors.ink,
            )
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Find a thinker…", color = colors.muted, fontSize = 13.sp) },
                singleLine = true,
                shape = RoundedCornerShape(999.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = colors.brass,
                    unfocusedBorderColor = colors.rule,
                    focusedContainerColor = colors.surface,
                    unfocusedContainerColor = colors.surface,
                    focusedTextColor = colors.ink,
                    unfocusedTextColor = colors.ink,
                ),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(12.dp))

            LazyColumn(
                modifier = Modifier.heightIn(max = 380.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (showAutoRouteOption && query.isBlank()) {
                    item {
                        val active = selectedPersonaId == null
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(if (active) colors.surface else colors.elevated)
                                .border(
                                    1.dp,
                                    if (active) colors.brass.copy(alpha = 0.6f) else colors.rule.copy(alpha = 0.4f),
                                    RoundedCornerShape(14.dp),
                                )
                                .clickable {
                                    onSelect(null)
                                    onDismiss()
                                }
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                        ) {
                            Text(
                                text = "Auto-route (Best match)",
                                fontFamily = JakartaFont,
                                fontWeight = FontWeight.Medium,
                                fontSize = 13.5.sp,
                                color = if (active) colors.brass else colors.ink,
                            )
                            Text(
                                text = "Matches your question to the strongest primary library",
                                fontFamily = JakartaFont,
                                fontSize = 11.5.sp,
                                color = colors.muted,
                            )
                        }
                    }
                }

                items(filtered, key = { it.id }) { persona ->
                    val active = selectedPersonaId == persona.id
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(if (active) colors.surface else colors.elevated)
                            .clickable {
                                onSelect(persona)
                                onDismiss()
                            }
                            .padding(horizontal = 14.dp, vertical = 9.dp),
                    ) {
                        Text(
                            text = persona.name,
                            fontFamily = JakartaFont,
                            fontWeight = FontWeight.Medium,
                            fontSize = 13.5.sp,
                            color = if (active) colors.brass else colors.ink,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (persona.essence.isNotBlank()) {
                            Text(
                                text = persona.essence,
                                fontFamily = JakartaFont,
                                fontSize = 11.5.sp,
                                color = colors.muted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }
    }
}
