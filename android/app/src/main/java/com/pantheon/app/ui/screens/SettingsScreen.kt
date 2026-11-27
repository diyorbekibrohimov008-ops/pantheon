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
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pantheon.app.theme.JakartaFont
import com.pantheon.app.theme.LocalPantheonColors
import com.pantheon.app.theme.NewsreaderFont
import com.pantheon.app.ui.PantheonUiState
import com.pantheon.app.ui.components.PantheonLogo

@Composable
fun SettingsScreen(
    state: PantheonUiState,
    onOpenDrawer: () -> Unit,
    onSaveServer: (String, String) -> Unit,
    onSelectModel: (String, String) -> Unit,
    onSetThinkFirst: (Boolean) -> Unit,
    onRestoreArchived: (String) -> Unit,
) {
    val colors = LocalPantheonColors.current
    var urlDraft by remember(state.prefs.serverUrl) { mutableStateOf(state.prefs.serverUrl) }
    var tokenDraft by remember(state.prefs.accessToken) { mutableStateOf(state.prefs.accessToken) }

    val deletedCount = remember(state.archivedItems) {
        state.archivedItems.count { it.deletedFromApp }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        // Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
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
                text = "Settings",
                fontFamily = NewsreaderFont,
                fontSize = 24.sp,
                color = colors.ink,
            )
        }
        HorizontalDivider(color = colors.rule.copy(alpha = 0.8f))

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 18.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            // Section 1: Home Laptop Connection (Tailscale / Wi-Fi)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(colors.surface)
                    .border(1.dp, colors.rule, RoundedCornerShape(18.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = "Home laptop connection",
                        fontFamily = NewsreaderFont,
                        fontSize = 20.sp,
                        color = colors.ink,
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(if (state.connected) colors.success else colors.brass),
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = if (state.connected) "Connected" else "Offline",
                            fontFamily = JakartaFont,
                            fontSize = 11.5.sp,
                            color = colors.muted,
                        )
                    }
                }

                Text(
                    text = "Enter your laptop's Tailscale URL (http://100.x.y.z:3456) to use Pantheon from the office or anywhere, or your home Wi-Fi URL. Run launcher/setup-mobile-access.ps1 on your laptop to view both.",
                    fontFamily = JakartaFont,
                    fontSize = 12.sp,
                    lineHeight = 18.sp,
                    color = colors.muted,
                )

                OutlinedTextField(
                    value = urlDraft,
                    onValueChange = { urlDraft = it },
                    label = { Text("Laptop Server URL", fontSize = 12.sp) },
                    placeholder = { Text("http://100.x.y.z:3456", color = colors.muted) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = colors.brass,
                        unfocusedBorderColor = colors.rule,
                        focusedContainerColor = colors.elevated,
                        unfocusedContainerColor = colors.elevated,
                        focusedTextColor = colors.ink,
                        unfocusedTextColor = colors.ink,
                        focusedLabelColor = colors.brass,
                        unfocusedLabelColor = colors.muted,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                OutlinedTextField(
                    value = tokenDraft,
                    onValueChange = { tokenDraft = it },
                    label = { Text("Private Access Token", fontSize = 12.sp) },
                    placeholder = { Text("Paste token from laptop setup script", color = colors.muted) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = colors.brass,
                        unfocusedBorderColor = colors.rule,
                        focusedContainerColor = colors.elevated,
                        unfocusedContainerColor = colors.elevated,
                        focusedTextColor = colors.ink,
                        unfocusedTextColor = colors.ink,
                        focusedLabelColor = colors.brass,
                        unfocusedLabelColor = colors.muted,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        text = if (state.connecting) "Testing…" else "Save & connect",
                        fontFamily = JakartaFont,
                        fontWeight = FontWeight.Medium,
                        fontSize = 13.sp,
                        color = colors.brassFg,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(colors.brass)
                            .clickable(enabled = !state.connecting) {
                                onSaveServer(urlDraft, tokenDraft)
                            }
                            .padding(horizontal = 18.dp, vertical = 9.dp),
                    )
                }

                if (!state.connectionMessage.isNullOrBlank()) {
                    Text(
                        text = state.connectionMessage,
                        fontFamily = JakartaFont,
                        fontSize = 12.sp,
                        color = if (state.connected) colors.success else colors.brass,
                    )
                }
            }

            // Section 2: Model & Reasoning
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Active model (Local GPU)",
                    fontFamily = NewsreaderFont,
                    fontSize = 20.sp,
                    color = colors.ink,
                )

                state.models.forEach { preset ->
                    val selected = state.prefs.backend == "direct" && state.prefs.modelId == preset.id
                    ModelOptionCard(
                        title = preset.shortLabel,
                        subtitle = preset.label,
                        selected = selected,
                        onClick = { onSelectModel("direct", preset.id) },
                    )
                }

                ModelOptionCard(
                    title = "Direct Library (Quotes only)",
                    subtitle = "Returns raw verbatim primary-source passages with zero AI model usage.",
                    selected = state.prefs.backend == "library",
                    onClick = { onSelectModel("library", state.prefs.modelId) },
                )

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(colors.surface)
                        .border(1.dp, colors.rule, RoundedCornerShape(16.dp))
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Think before answering",
                            fontFamily = JakartaFont,
                            fontWeight = FontWeight.Medium,
                            fontSize = 13.5.sp,
                            color = colors.ink,
                        )
                        Text(
                            text = "Lets Qwen 3.5 reason privately before replying. Automatically off for voice.",
                            fontFamily = JakartaFont,
                            fontSize = 11.5.sp,
                            color = colors.muted,
                        )
                    }
                    Spacer(Modifier.width(10.dp))
                    Switch(
                        checked = state.prefs.thinkFirst,
                        onCheckedChange = onSetThinkFirst,
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = colors.brassFg,
                            checkedTrackColor = colors.brass,
                        ),
                    )
                }
            }

            // Section 3: Permanent Chat Archive
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                HorizontalDivider(color = colors.rule)
                Spacer(Modifier.height(2.dp))
                Text(
                    text = "Permanent chat archive",
                    fontFamily = NewsreaderFont,
                    fontSize = 20.sp,
                    color = colors.ink,
                )
                Text(
                    text = "Every chat — including deleted chats and earlier edit branches — is saved permanently on your laptop SSD. Deleting a chat never removes its archive file.",
                    fontFamily = JakartaFont,
                    fontSize = 12.sp,
                    lineHeight = 18.sp,
                    color = colors.muted,
                )

                if (state.archiveDir.isNotBlank()) {
                    Text(
                        text = "Laptop vault: ${state.archiveDir}",
                        fontFamily = JakartaFont,
                        fontSize = 11.5.sp,
                        color = colors.ink,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.surface)
                            .border(1.dp, colors.rule, RoundedCornerShape(12.dp))
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                    )
                }

                Text(
                    text = "${state.archivedItems.size} archived · $deletedCount deleted from sidebar",
                    fontFamily = JakartaFont,
                    fontSize = 12.sp,
                    color = colors.muted,
                )

                if (!state.archiveActionMessage.isNullOrBlank()) {
                    Text(
                        text = state.archiveActionMessage,
                        fontFamily = JakartaFont,
                        fontSize = 12.sp,
                        color = colors.brass,
                    )
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(colors.surface)
                        .border(1.dp, colors.rule, RoundedCornerShape(16.dp)),
                ) {
                    if (state.archivedItems.isEmpty()) {
                        Text(
                            text = "No archived chats loaded yet.",
                            fontFamily = JakartaFont,
                            fontSize = 12.5.sp,
                            color = colors.muted,
                            modifier = Modifier.padding(14.dp),
                        )
                    } else {
                        state.archivedItems.take(30).forEachIndexed { idx, item ->
                            if (idx > 0) HorizontalDivider(color = colors.rule.copy(alpha = 0.6f))
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = item.title,
                                        fontFamily = JakartaFont,
                                        fontSize = 13.5.sp,
                                        color = colors.ink,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = buildString {
                                            append("${item.turnCount} entries")
                                            if (item.deletedFromApp) append(" · Deleted from sidebar")
                                        },
                                        fontFamily = JakartaFont,
                                        fontSize = 11.sp,
                                        color = if (item.deletedFromApp) colors.brass else colors.muted,
                                    )
                                }
                                if (item.deletedFromApp) {
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        text = "Restore",
                                        fontFamily = JakartaFont,
                                        fontWeight = FontWeight.Medium,
                                        fontSize = 12.sp,
                                        color = colors.brass,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(999.dp))
                                            .border(1.dp, colors.brass, RoundedCornerShape(999.dp))
                                            .clickable { onRestoreArchived(item.id) }
                                            .padding(horizontal = 12.dp, vertical = 5.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun ModelOptionCard(
    title: String,
    subtitle: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val colors = LocalPantheonColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(
                1.dp,
                if (selected) colors.brass else colors.rule,
                RoundedCornerShape(16.dp),
            )
            .clickable { onClick() }
            .padding(horizontal = 10.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(
            selected = selected,
            onClick = onClick,
            colors = RadioButtonDefaults.colors(
                selectedColor = colors.brass,
                unselectedColor = colors.muted,
            ),
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                fontFamily = JakartaFont,
                fontWeight = FontWeight.Medium,
                fontSize = 14.sp,
                color = colors.ink,
            )
            Text(
                text = subtitle,
                fontFamily = JakartaFont,
                fontSize = 11.5.sp,
                lineHeight = 16.sp,
                color = colors.muted,
            )
        }
    }
}
