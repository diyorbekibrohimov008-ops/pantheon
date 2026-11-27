package com.pantheon.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Explore
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.ShowChart
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pantheon.app.data.AttachmentDto
import com.pantheon.app.theme.JakartaFont
import com.pantheon.app.theme.LocalPantheonColors
import com.pantheon.app.theme.NewsreaderFont
import com.pantheon.app.ui.PantheonUiState
import com.pantheon.app.ui.components.ComposerCard
import com.pantheon.app.ui.components.MindPickerSheet
import com.pantheon.app.ui.components.PantheonLogo

private data class StarterItem(
    val icon: ImageVector,
    val prompt: String,
)

private val HOME_STARTERS = listOf(
    StarterItem(Icons.Rounded.Shield, "What would Machiavelli say about hiring mercenaries?"),
    StarterItem(Icons.Rounded.Explore, "Ask Seneca how to stay steady when everything feels urgent"),
    StarterItem(Icons.Rounded.ShowChart, "How does Warren Buffett spot a durable business moat?"),
)

@Composable
fun HomeScreen(
    state: PantheonUiState,
    attachments: List<AttachmentDto>,
    onOpenDrawer: () -> Unit,
    onOpenSettings: () -> Unit,
    onAttachClick: () -> Unit,
    onRemoveAttachment: (String) -> Unit,
    onSelectPersona: (com.pantheon.app.data.PersonaSummaryDto?) -> Unit,
    onPinQuoteAuthor: () -> Unit,
    onSelectModel: (String, String) -> Unit,
    onSend: (String) -> Unit,
) {
    val colors = LocalPantheonColors.current
    var inputText by remember { mutableStateOf("") }
    var showMindPicker by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas)
            .drawBehind {
                // Subtle warm radial ambient aura matching desktop .hero-aura
                val center = Offset(size.width * 0.5f, size.height * 0.48f)
                val radius = size.maxDimension * 0.55f
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            colors.auraPrimary,
                            colors.auraSecondary,
                            Color.Transparent,
                        ),
                        center = center,
                        radius = radius,
                    ),
                    radius = radius,
                    center = center,
                )
            }
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 12.dp),
        ) {
            // Top bar: Pantheon logo button (opens drawer) + subtle laptop connection pill
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable { onOpenDrawer() }
                        .padding(end = 10.dp, top = 4.dp, bottom = 4.dp),
                ) {
                    PantheonLogo(size = 30.dp)
                    Spacer(Modifier.width(9.dp))
                    Text(
                        text = "Pantheon",
                        fontFamily = NewsreaderFont,
                        fontWeight = FontWeight.Medium,
                        fontSize = 19.sp,
                        color = colors.ink,
                    )
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(colors.surface)
                        .border(1.dp, colors.rule, RoundedCornerShape(999.dp))
                        .clickable { onOpenSettings() }
                        .padding(horizontal = 11.dp, vertical = 6.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(if (state.connected) colors.success else colors.brass),
                    )
                    Spacer(Modifier.width(7.dp))
                    Text(
                        text = when {
                            state.connecting -> "Connecting…"
                            state.connected -> "Laptop online"
                            state.prefs.serverUrl.isBlank() -> "Connect laptop"
                            else -> "Offline"
                        },
                        fontFamily = JakartaFont,
                        fontSize = 11.5.sp,
                        color = colors.muted,
                    )
                }
            }

            Spacer(Modifier.weight(1f))

            // Random primary-source quote + clickable author attribution
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp),
            ) {
                Text(
                    text = "“${state.currentQuote.text}”",
                    fontFamily = NewsreaderFont,
                    fontSize = 23.sp,
                    lineHeight = 31.sp,
                    color = colors.ink,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(10.dp))
                Text(
                    text = "— ${state.currentQuote.author}",
                    fontFamily = JakartaFont,
                    fontSize = 13.sp,
                    color = colors.muted,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable(enabled = state.currentQuote.personaId.isNotBlank()) {
                            onPinQuoteAuthor()
                        }
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }

            Spacer(Modifier.height(26.dp))

            // Centered elevated rounded Hero Composer
            ComposerCard(
                isHero = true,
                text = inputText,
                onTextChange = { inputText = it },
                placeholder = state.selectedHomePersona?.let { "Ask ${it.shortName}…" } ?: "Ask Pantheon",
                attachments = attachments,
                onAttachClick = onAttachClick,
                onRemoveAttachment = onRemoveAttachment,
                generating = state.generating,
                selectedPersona = state.selectedHomePersona,
                onMindPickerClick = { showMindPicker = true },
                onClearPersona = { onSelectPersona(null) },
                activeBackend = state.prefs.backend,
                activeModelId = state.prefs.modelId,
                modelPresets = state.models,
                onSelectModel = onSelectModel,
                onSubmit = {
                    val toSend = inputText
                    inputText = ""
                    onSend(toSend)
                },
            )

            Spacer(Modifier.height(22.dp))

            // 3 concise recommended starter lines (exact laptop parity)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                HOME_STARTERS.forEach { starter ->
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(999.dp))
                            .clickable { onSend(starter.prompt) }
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                    ) {
                        Icon(
                            imageVector = starter.icon,
                            contentDescription = null,
                            tint = colors.muted.copy(alpha = 0.8f),
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(Modifier.width(12.dp))
                        Text(
                            text = starter.prompt,
                            fontFamily = JakartaFont,
                            fontSize = 13.sp,
                            color = colors.muted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }

            Spacer(Modifier.weight(0.75f))
        }
    }

    if (showMindPicker) {
        MindPickerSheet(
            title = "Choose a thinker",
            personas = state.personas,
            selectedPersonaId = state.selectedHomePersona?.id,
            showAutoRouteOption = true,
            onSelect = { onSelectPersona(it) },
            onDismiss = { showMindPicker = false },
        )
    }
}
