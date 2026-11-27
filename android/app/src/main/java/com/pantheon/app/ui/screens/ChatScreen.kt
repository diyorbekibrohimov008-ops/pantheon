package com.pantheon.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.VolumeOff
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pantheon.app.data.AttachmentDto
import com.pantheon.app.data.FileParser
import com.pantheon.app.data.PassageDto
import com.pantheon.app.data.StoredTurnDto
import com.pantheon.app.theme.JakartaFont
import com.pantheon.app.theme.LocalPantheonColors
import com.pantheon.app.theme.NewsreaderFont
import com.pantheon.app.ui.PantheonUiState
import com.pantheon.app.ui.components.ComposerCard
import com.pantheon.app.ui.components.PantheonLogo
import com.pantheon.app.voice.VoiceStatus

@Composable
fun ChatScreen(
    state: PantheonUiState,
    attachments: List<AttachmentDto>,
    onOpenDrawer: () -> Unit,
    onAttachClick: () -> Unit,
    onRemoveAttachment: (String) -> Unit,
    onSelectModel: (String, String) -> Unit,
    onToggleSpeakReplies: () -> Unit,
    onMicClick: () -> Unit,
    onSend: (String) -> Unit,
    onStop: () -> Unit,
    onEditTurn: (Int, String, List<AttachmentDto>?) -> Unit,
    onOpenCitations: (String, List<PassageDto>) -> Unit,
    onOpenAskAnother: (Int) -> Unit,
    onDismissError: () -> Unit,
    personaDisplayName: (String?) -> String,
) {
    val colors = LocalPantheonColors.current
    val conv = state.activeConversation
    val fixedPersona = remember(conv?.fixedPersonaId, state.personas) {
        if (conv?.mode == "fixed" && conv.fixedPersonaId != null) {
            state.personas.find { it.id == conv.fixedPersonaId }
        } else null
    }
    var inputText by remember { mutableStateOf("") }
    var modelMenuOpen by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()

    val turnCount = conv?.turns?.size ?: 0
    val lastContentLen = conv?.turns?.lastOrNull()?.content?.length ?: 0
    LaunchedEffect(turnCount, lastContentLen) {
        if (turnCount > 0) {
            listState.animateScrollToItem(turnCount - 1)
        }
    }

    val modelShortLabel = remember(state.prefs.backend, state.prefs.modelId, state.models) {
        if (state.prefs.backend == "library") {
            "Library"
        } else {
            state.models.find { it.id == state.prefs.modelId }?.shortLabel ?: "Qwen 3.5"
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        // Conversation header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(colors.canvas)
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable { onOpenDrawer() }
                    .padding(2.dp),
            ) {
                PantheonLogo(size = 28.dp)
            }
            Spacer(Modifier.width(10.dp))
            Text(
                text = fixedPersona?.name ?: conv?.title ?: "Pantheon",
                fontFamily = NewsreaderFont,
                fontWeight = FontWeight.Medium,
                fontSize = 18.sp,
                color = colors.brass,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )

            // Quick Model Switcher pill
            Box {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(colors.surface)
                        .border(1.dp, colors.rule, RoundedCornerShape(999.dp))
                        .clickable { modelMenuOpen = true }
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                ) {
                    Text(
                        text = modelShortLabel,
                        fontFamily = JakartaFont,
                        fontSize = 11.sp,
                        color = colors.ink,
                    )
                    Icon(
                        imageVector = Icons.Rounded.KeyboardArrowDown,
                        contentDescription = "Switch model",
                        tint = colors.muted,
                        modifier = Modifier.size(14.dp),
                    )
                }

                DropdownMenu(
                    expanded = modelMenuOpen,
                    onDismissRequest = { modelMenuOpen = false },
                    containerColor = colors.elevated,
                ) {
                    state.models.forEach { preset ->
                        val active = state.prefs.backend == "direct" && state.prefs.modelId == preset.id
                        DropdownMenuItem(
                            text = {
                                Text(
                                    text = "${preset.shortLabel} (RTX GPU)",
                                    fontFamily = JakartaFont,
                                    fontSize = 12.5.sp,
                                    color = if (active) colors.brass else colors.ink,
                                )
                            },
                            onClick = {
                                modelMenuOpen = false
                                onSelectModel("direct", preset.id)
                            },
                        )
                    }
                    DropdownMenuItem(
                        text = {
                            Text(
                                text = "Direct Library (Quotes only)",
                                fontFamily = JakartaFont,
                                fontSize = 12.5.sp,
                                color = if (state.prefs.backend == "library") colors.brass else colors.ink,
                            )
                        },
                        onClick = {
                            modelMenuOpen = false
                            onSelectModel("library", state.prefs.modelId)
                        },
                    )
                }
            }

            Spacer(Modifier.width(6.dp))

            // Voice speak replies toggle
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(32.dp)
                    .clip(CircleShape)
                    .background(if (state.speakReplies) colors.brass.copy(alpha = 0.16f) else colors.surface)
                    .border(
                        1.dp,
                        if (state.speakReplies) colors.brass else colors.rule,
                        CircleShape,
                    )
                    .clickable { onToggleSpeakReplies() },
            ) {
                Icon(
                    imageVector = if (state.speakReplies) Icons.Rounded.VolumeUp else Icons.Rounded.VolumeOff,
                    contentDescription = "Toggle spoken replies",
                    tint = if (state.speakReplies) colors.brass else colors.muted,
                    modifier = Modifier.size(16.dp),
                )
            }

            Spacer(Modifier.width(6.dp))

            // Voice mic button
            val listening = state.voiceStatus == VoiceStatus.Listening
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(32.dp)
                    .clip(CircleShape)
                    .background(if (listening) colors.brass else colors.surface)
                    .border(1.dp, if (listening) colors.brass else colors.rule, CircleShape)
                    .clickable { onMicClick() },
            ) {
                Icon(
                    imageVector = if (listening) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                    contentDescription = if (listening) "Stop listening" else "Speak question",
                    tint = if (listening) colors.brassFg else colors.muted,
                    modifier = Modifier.size(16.dp),
                )
            }
        }
        HorizontalDivider(color = colors.rule.copy(alpha = 0.8f))

        // Error banner if offline / auth issue
        if (state.chatError != null || state.voiceError != null) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.surface)
                    .padding(horizontal = 16.dp, vertical = 10.dp),
            ) {
                Text(
                    text = state.chatError ?: state.voiceError ?: "",
                    fontFamily = JakartaFont,
                    fontSize = 12.sp,
                    color = colors.brass,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = "Dismiss",
                    fontFamily = JakartaFont,
                    fontWeight = FontWeight.Medium,
                    fontSize = 12.sp,
                    color = colors.muted,
                    modifier = Modifier.clickable { onDismissError() },
                )
            }
            HorizontalDivider(color = colors.rule)
        }

        // Reading folio message stream
        LazyColumn(
            state = listState,
            contentPadding = PaddingValues(horizontal = 18.dp, vertical = 18.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            if (fixedPersona != null) {
                item(key = "persona_banner") {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 8.dp),
                    ) {
                        Text(
                            text = fixedPersona.essence,
                            fontFamily = JakartaFont,
                            fontSize = 13.5.sp,
                            lineHeight = 20.sp,
                            color = colors.muted,
                        )
                        if (fixedPersona.libraryNote.isNotBlank()) {
                            Spacer(Modifier.height(4.dp))
                            Text(
                                text = "Library: ${fixedPersona.libraryNote}",
                                fontFamily = JakartaFont,
                                fontSize = 11.5.sp,
                                color = colors.muted.copy(alpha = 0.8f),
                            )
                        }
                        Spacer(Modifier.height(12.dp))
                        HorizontalDivider(color = colors.rule.copy(alpha = 0.7f))
                    }
                }
            }

            if (conv == null || conv.turns.isEmpty()) {
                item(key = "empty_room") {
                    Text(
                        text = if (fixedPersona != null) {
                            "You are in the reading room with ${fixedPersona.name}. Write or speak a question to draw from their works."
                        } else {
                            "Ask any question below or tap the mic. Pantheon will match the thinker whose own library speaks most directly to it."
                        },
                        fontFamily = NewsreaderFont,
                        fontSize = 17.sp,
                        lineHeight = 26.sp,
                        color = colors.muted,
                        modifier = Modifier.padding(vertical = 12.dp),
                    )
                }
            } else {
                itemsIndexed(
                    items = conv.turns,
                    key = { idx, turn -> "$idx-${turn.role}-${turn.personaId ?: ""}" },
                ) { idx, turn ->
                    if (turn.role == "user") {
                        UserTurnCard(
                            turn = turn,
                            disabled = state.generating,
                            onSaveEdit = { newText -> onEditTurn(idx, newText, turn.attachments) },
                        )
                    } else {
                        val speaker = personaDisplayName(turn.personaId)
                        val isLastStreaming = state.generating && idx == conv.turns.lastIndex
                        AssistantTurnCard(
                            turn = turn,
                            speakerName = speaker,
                            loadingStatus = if (isLastStreaming) state.statusNote else null,
                            onOpenCitations = {
                                val srcs = turn.sources ?: emptyList()
                                if (srcs.isNotEmpty()) onOpenCitations(speaker, srcs)
                            },
                            onAskAnother = { onOpenAskAnother(idx) },
                        )
                    }
                }
            }
        }

        // Sticky bottom dock Composer
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            ComposerCard(
                isHero = false,
                text = inputText,
                onTextChange = { inputText = it },
                placeholder = fixedPersona?.let { "Write to ${it.shortName}…" }
                    ?: "Ask Pantheon, or name a thinker…",
                attachments = attachments,
                onAttachClick = onAttachClick,
                onRemoveAttachment = onRemoveAttachment,
                generating = state.generating,
                onStop = onStop,
                onSubmit = {
                    val toSend = inputText
                    inputText = ""
                    onSend(toSend)
                },
            )
        }
    }
}

@Composable
private fun UserTurnCard(
    turn: StoredTurnDto,
    disabled: Boolean,
    onSaveEdit: (String) -> Unit,
) {
    val colors = LocalPantheonColors.current
    var editing by remember { mutableStateOf(false) }
    var draft by remember(turn.content) { mutableStateOf(turn.content) }

    Row(modifier = Modifier.fillMaxWidth()) {
        Box(
            modifier = Modifier
                .width(2.dp)
                .height(36.dp)
                .background(colors.rule),
        )
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "You",
                    fontFamily = JakartaFont,
                    fontSize = 11.5.sp,
                    color = colors.muted,
                )
                if (!editing && !disabled) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable {
                                draft = turn.content
                                editing = true
                            }
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Edit,
                            contentDescription = "Edit question",
                            tint = colors.muted,
                            modifier = Modifier.size(12.dp),
                        )
                        Spacer(Modifier.width(4.dp))
                        Text(
                            text = "Edit",
                            fontFamily = JakartaFont,
                            fontSize = 11.5.sp,
                            color = colors.muted,
                        )
                    }
                }
            }

            Spacer(Modifier.height(4.dp))

            if (editing) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    shape = RoundedCornerShape(14.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = colors.brass,
                        unfocusedBorderColor = colors.rule,
                        focusedContainerColor = colors.elevated,
                        unfocusedContainerColor = colors.elevated,
                        focusedTextColor = colors.ink,
                        unfocusedTextColor = colors.ink,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "Save & restart",
                        fontFamily = JakartaFont,
                        fontWeight = FontWeight.Medium,
                        fontSize = 12.sp,
                        color = colors.brassFg,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(colors.brass)
                            .clickable(enabled = draft.isNotBlank()) {
                                editing = false
                                onSaveEdit(draft.trim())
                            }
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                    )
                    Text(
                        text = "Cancel",
                        fontFamily = JakartaFont,
                        fontSize = 12.sp,
                        color = colors.muted,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .border(1.dp, colors.rule, RoundedCornerShape(999.dp))
                            .clickable { editing = false }
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                    )
                }
            } else {
                Text(
                    text = turn.content,
                    fontFamily = JakartaFont,
                    fontSize = 15.sp,
                    lineHeight = 22.sp,
                    color = colors.ink,
                )
                if (!turn.attachments.isNullOrEmpty()) {
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        turn.attachments.forEach { att ->
                            Text(
                                text = "${att.name} · ${FileParser.formatFileSize(att.size)}",
                                fontFamily = JakartaFont,
                                fontSize = 11.sp,
                                color = colors.muted,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(colors.surface)
                                    .border(1.dp, colors.rule, RoundedCornerShape(999.dp))
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AssistantTurnCard(
    turn: StoredTurnDto,
    speakerName: String,
    loadingStatus: String?,
    onOpenCitations: () -> Unit,
    onAskAnother: () -> Unit,
) {
    val colors = LocalPantheonColors.current
    var showReasoning by remember { mutableStateOf(false) }
    val sourceCount = turn.sources?.size ?: 0

    Column(modifier = Modifier.fillMaxWidth()) {
        HorizontalDivider(color = colors.rule.copy(alpha = 0.8f))
        Spacer(Modifier.height(14.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = speakerName,
                    fontFamily = NewsreaderFont,
                    fontWeight = FontWeight.Medium,
                    fontSize = 19.sp,
                    color = colors.brass,
                )
                if (!turn.routeReason.isNullOrBlank()) {
                    Text(
                        text = turn.routeReason,
                        fontFamily = JakartaFont,
                        fontSize = 11.sp,
                        color = colors.muted,
                    )
                }
            }
        }

        if (turn.libraryMissing == true) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = "Library unavailable — answering from persona profile only.",
                fontFamily = JakartaFont,
                fontSize = 11.5.sp,
                color = colors.brass,
            )
        }

        if (!turn.reasoning.isNullOrBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(
                text = if (showReasoning) "Hide private reasoning" else "Show private reasoning",
                fontFamily = JakartaFont,
                fontSize = 12.sp,
                color = colors.muted,
                modifier = Modifier.clickable { showReasoning = !showReasoning },
            )
            if (showReasoning) {
                Spacer(Modifier.height(6.dp))
                Text(
                    text = turn.reasoning,
                    fontFamily = JakartaFont,
                    fontSize = 12.sp,
                    lineHeight = 18.sp,
                    color = colors.muted,
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(colors.surface, RoundedCornerShape(10.dp))
                        .padding(10.dp),
                )
            }
        }

        Spacer(Modifier.height(10.dp))

        if (turn.content.isNotBlank()) {
            Text(
                text = turn.content,
                fontFamily = NewsreaderFont,
                fontSize = 17.sp,
                lineHeight = 28.sp,
                color = colors.ink,
            )
        } else {
            Text(
                text = loadingStatus ?: "Consulting primary sources…",
                fontFamily = NewsreaderFont,
                fontStyle = FontStyle.Italic,
                fontSize = 15.sp,
                color = colors.muted,
            )
        }

        if (turn.content.isNotBlank()) {
            Spacer(Modifier.height(12.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (sourceCount > 0) {
                    Text(
                        text = "$sourceCount ${if (sourceCount == 1) "citation" else "citations"}",
                        fontFamily = JakartaFont,
                        fontWeight = FontWeight.Medium,
                        fontSize = 12.sp,
                        color = colors.slateInk,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(colors.surface)
                            .border(1.dp, colors.rule, RoundedCornerShape(999.dp))
                            .clickable { onOpenCitations() }
                            .padding(horizontal = 10.dp, vertical = 4.dp),
                    )
                }
                Text(
                    text = "Ask someone else",
                    fontFamily = JakartaFont,
                    fontSize = 12.sp,
                    color = colors.muted,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable { onAskAnother() }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
            }
        }
    }
}
