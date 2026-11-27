package com.pantheon.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.AutoStories
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pantheon.app.data.AttachmentDto
import com.pantheon.app.data.FileParser
import com.pantheon.app.data.ModelPresetDto
import com.pantheon.app.data.PersonaSummaryDto
import com.pantheon.app.theme.JakartaFont
import com.pantheon.app.theme.LocalPantheonColors

@Composable
fun ComposerCard(
    isHero: Boolean,
    text: String,
    onTextChange: (String) -> Unit,
    placeholder: String,
    attachments: List<AttachmentDto>,
    onAttachClick: () -> Unit,
    onRemoveAttachment: (String) -> Unit,
    generating: Boolean = false,
    onSubmit: () -> Unit,
    onStop: (() -> Unit)? = null,
    selectedPersona: PersonaSummaryDto? = null,
    onMindPickerClick: (() -> Unit)? = null,
    onClearPersona: (() -> Unit)? = null,
    activeBackend: String? = null,
    activeModelId: String? = null,
    modelPresets: List<ModelPresetDto> = emptyList(),
    onSelectModel: ((backend: String, modelId: String) -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val colors = LocalPantheonColors.current
    val corner = if (isHero) 28.dp else 22.dp
    val canSend = (text.isNotBlank() || attachments.isNotEmpty()) && !generating
    var modelMenuExpanded by remember { mutableStateOf(false) }

    val activeModelLabel = remember(activeBackend, activeModelId, modelPresets) {
        when (activeBackend) {
            "library" -> "Direct Library"
            else -> modelPresets.find { it.id == activeModelId }?.shortLabel
                ?: activeModelId?.substringAfterLast('/')
                ?: "Qwen 3.5 9B"
        }
    }

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(corner),
        color = colors.elevated,
        shadowElevation = if (isHero) 8.dp else 4.dp,
        tonalElevation = 0.dp,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, colors.rule, RoundedCornerShape(corner))
                .padding(
                    start = if (isHero) 16.dp else 14.dp,
                    end = if (isHero) 14.dp else 12.dp,
                    top = if (isHero) 14.dp else 10.dp,
                    bottom = if (isHero) 12.dp else 10.dp,
                ),
        ) {
            if (attachments.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState())
                        .padding(bottom = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    attachments.forEach { att ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(colors.surface)
                                .border(1.dp, colors.rule, RoundedCornerShape(999.dp))
                                .padding(horizontal = 10.dp, vertical = 5.dp),
                        ) {
                            Text(
                                text = att.name,
                                fontFamily = JakartaFont,
                                fontWeight = FontWeight.Medium,
                                fontSize = 11.5.sp,
                                color = colors.ink,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.widthIn(max = 130.dp),
                            )
                            Spacer(Modifier.width(5.dp))
                            Text(
                                text = FileParser.formatFileSize(att.size),
                                fontFamily = JakartaFont,
                                fontSize = 10.5.sp,
                                color = colors.muted,
                            )
                            Spacer(Modifier.width(4.dp))
                            Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = "Remove ${att.name}",
                                tint = colors.muted,
                                modifier = Modifier
                                    .size(14.dp)
                                    .clickable { onRemoveAttachment(att.id) },
                            )
                        }
                    }
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp, vertical = if (isHero) 4.dp else 2.dp),
            ) {
                if (text.isEmpty()) {
                    Text(
                        text = placeholder,
                        fontFamily = JakartaFont,
                        fontSize = if (isHero) 16.sp else 15.sp,
                        color = colors.muted.copy(alpha = 0.78f),
                    )
                }
                BasicTextField(
                    value = text,
                    onValueChange = onTextChange,
                    textStyle = TextStyle(
                        fontFamily = JakartaFont,
                        fontSize = if (isHero) 16.sp else 15.sp,
                        lineHeight = 23.sp,
                        color = colors.ink,
                    ),
                    cursorBrush = SolidColor(colors.brass),
                    maxLines = if (isHero) 6 else 5,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 2.dp),
                )
            }

            Spacer(Modifier.height(if (isHero) 12.dp else 8.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .clickable(enabled = !generating) { onAttachClick() },
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Add,
                            contentDescription = "Attach local file",
                            tint = colors.ink.copy(alpha = 0.85f),
                            modifier = Modifier.size(20.dp),
                        )
                    }

                    if (onMindPickerClick != null) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(colors.surface)
                                .border(1.dp, colors.rule, RoundedCornerShape(999.dp))
                                .clickable { onMindPickerClick() }
                                .padding(horizontal = 11.dp, vertical = 6.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.AutoStories,
                                contentDescription = null,
                                tint = colors.brass,
                                modifier = Modifier.size(14.dp),
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = selectedPersona?.shortName ?: "Auto-route",
                                fontFamily = JakartaFont,
                                fontWeight = FontWeight.Medium,
                                fontSize = 12.sp,
                                color = colors.ink,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.widthIn(max = 112.dp),
                            )
                            if (selectedPersona != null && onClearPersona != null) {
                                Spacer(Modifier.width(4.dp))
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = "Clear thinker",
                                    tint = colors.muted,
                                    modifier = Modifier
                                        .size(14.dp)
                                        .clickable { onClearPersona() },
                                )
                            }
                        }
                    }
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (onSelectModel != null && activeBackend != null) {
                        Box {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .clickable { modelMenuExpanded = true }
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                            ) {
                                Text(
                                    text = activeModelLabel,
                                    fontFamily = JakartaFont,
                                    fontWeight = FontWeight.Medium,
                                    fontSize = 12.sp,
                                    color = colors.muted,
                                    maxLines = 1,
                                )
                                Spacer(Modifier.width(2.dp))
                                Icon(
                                    imageVector = Icons.Rounded.KeyboardArrowDown,
                                    contentDescription = "Choose model",
                                    tint = colors.muted,
                                    modifier = Modifier.size(16.dp),
                                )
                            }

                            DropdownMenu(
                                expanded = modelMenuExpanded,
                                onDismissRequest = { modelMenuExpanded = false },
                                containerColor = colors.elevated,
                            ) {
                                modelPresets.forEach { preset ->
                                    val selected = activeBackend == "direct" && activeModelId == preset.id
                                    DropdownMenuItem(
                                        text = {
                                            Column {
                                                Text(
                                                    text = preset.shortLabel,
                                                    fontFamily = JakartaFont,
                                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                                    fontSize = 13.sp,
                                                    color = if (selected) colors.brass else colors.ink,
                                                )
                                                Text(
                                                    text = "Laptop RTX GPU · 1 in VRAM",
                                                    fontFamily = JakartaFont,
                                                    fontSize = 11.sp,
                                                    color = colors.muted,
                                                )
                                            }
                                        },
                                        onClick = {
                                            modelMenuExpanded = false
                                            onSelectModel("direct", preset.id)
                                        },
                                    )
                                }
                                val libSelected = activeBackend == "library"
                                DropdownMenuItem(
                                    text = {
                                        Column {
                                            Text(
                                                text = "Direct Library",
                                                fontFamily = JakartaFont,
                                                fontWeight = if (libSelected) FontWeight.SemiBold else FontWeight.Normal,
                                                fontSize = 13.sp,
                                                color = if (libSelected) colors.brass else colors.ink,
                                            )
                                            Text(
                                                text = "Verbatim quotes · zero AI",
                                                fontFamily = JakartaFont,
                                                fontSize = 11.sp,
                                                color = colors.muted,
                                            )
                                        }
                                    },
                                    onClick = {
                                        modelMenuExpanded = false
                                        onSelectModel("library", activeModelId ?: "")
                                    },
                                )
                            }
                        }
                    }

                    if (generating && onStop != null) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(colors.surface)
                                .border(1.dp, colors.brass, RoundedCornerShape(999.dp))
                                .clickable { onStop() }
                                .padding(horizontal = 12.dp, vertical = 7.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Stop,
                                contentDescription = "Stop",
                                tint = colors.brass,
                                modifier = Modifier.size(14.dp),
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(
                                text = "Stop",
                                fontFamily = JakartaFont,
                                fontWeight = FontWeight.Medium,
                                fontSize = 12.sp,
                                color = colors.brass,
                            )
                        }
                    } else {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(36.dp)
                                .clip(CircleShape)
                                .background(
                                    if (canSend) colors.brass else colors.brass.copy(alpha = 0.35f),
                                )
                                .clickable(enabled = canSend) { onSubmit() },
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.ArrowUpward,
                                contentDescription = "Send",
                                tint = colors.brassFg,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}
