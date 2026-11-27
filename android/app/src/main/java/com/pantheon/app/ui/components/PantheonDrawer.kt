package com.pantheon.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pantheon.app.data.ConversationDto
import com.pantheon.app.theme.JakartaFont
import com.pantheon.app.theme.LocalPantheonColors
import com.pantheon.app.theme.NewsreaderFont
import com.pantheon.app.ui.AppRoute

@Composable
fun PantheonDrawerContent(
    currentRoute: AppRoute,
    darkTheme: Boolean,
    chats: List<ConversationDto>,
    onCloseDrawer: () -> Unit,
    onToggleTheme: () -> Unit,
    onNewChat: () -> Unit,
    onOpenLibrary: () -> Unit,
    onOpenSettings: () -> Unit,
    onSelectChat: (String) -> Unit,
    onRenameChat: (ConversationDto) -> Unit,
    onDeleteChat: (ConversationDto) -> Unit,
) {
    val colors = LocalPantheonColors.current
    var searchOpen by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }

    val filteredChats = remember(chats, searchQuery) {
        val q = searchQuery.trim().lowercase()
        if (q.isEmpty()) chats else chats.filter { c ->
            c.title.lowercase().contains(q) ||
                (c.fixedPersonaId?.lowercase()?.contains(q) == true) ||
                c.turns.any { it.content.lowercase().contains(q) }
        }
    }

    ModalDrawerSheet(
        drawerContainerColor = colors.surface,
        drawerContentColor = colors.ink,
        modifier = Modifier.width(300.dp),
    ) {
        Column(
            modifier = Modifier
                .fillMaxHeight()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 14.dp, vertical = 12.dp),
        ) {
            // Row 1: Pantheon logo + name (tap to close drawer) | Search chats + Light/Dark toggle
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable { onCloseDrawer() }
                        .padding(end = 10.dp, top = 4.dp, bottom = 4.dp),
                ) {
                    PantheonLogo(size = 28.dp)
                    Spacer(Modifier.width(10.dp))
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
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(if (searchOpen) colors.elevated else Color.Transparent)
                            .clickable {
                                searchOpen = !searchOpen
                                if (!searchOpen) searchQuery = ""
                            },
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Search,
                            contentDescription = "Search chats",
                            tint = if (searchOpen) colors.brass else colors.muted,
                            modifier = Modifier.size(19.dp),
                        )
                    }

                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .clickable { onToggleTheme() },
                    ) {
                        Icon(
                            imageVector = if (darkTheme) Icons.Rounded.DarkMode else Icons.Rounded.LightMode,
                            contentDescription = if (darkTheme) "Switch to light mode" else "Switch to dark mode",
                            tint = colors.muted,
                            modifier = Modifier.size(19.dp),
                        )
                    }
                }
            }

            if (searchOpen) {
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
                    placeholder = { Text("Search chats…", fontSize = 12.5.sp, color = colors.muted) },
                    singleLine = true,
                    shape = RoundedCornerShape(999.dp),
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
            }

            Spacer(Modifier.height(14.dp))

            // Primary Navigation: New chat -> Library -> Settings (exact laptop order)
            DrawerNavRow(
                icon = Icons.Rounded.Edit,
                label = "New chat",
                active = currentRoute is AppRoute.Home,
                onClick = {
                    onNewChat()
                    onCloseDrawer()
                },
            )
            Spacer(Modifier.height(4.dp))
            DrawerNavRow(
                icon = Icons.Rounded.GridView,
                label = "Library",
                active = currentRoute is AppRoute.Library,
                onClick = {
                    onOpenLibrary()
                    onCloseDrawer()
                },
            )
            Spacer(Modifier.height(4.dp))
            DrawerNavRow(
                icon = Icons.Rounded.Settings,
                label = "Settings",
                active = currentRoute is AppRoute.Settings,
                onClick = {
                    onOpenSettings()
                    onCloseDrawer()
                },
            )

            // Flexible space pushes Chats cleanly into the lower half (matching desktop)
            Spacer(Modifier.weight(1f, fill = true))

            HorizontalDivider(color = colors.rule.copy(alpha = 0.7f))
            Spacer(Modifier.height(12.dp))

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = "Chats",
                    fontFamily = JakartaFont,
                    fontWeight = FontWeight.Medium,
                    fontSize = 12.sp,
                    color = colors.muted,
                )
                if (chats.isNotEmpty()) {
                    Text(
                        text = "${filteredChats.size}",
                        fontFamily = JakartaFont,
                        fontSize = 11.sp,
                        color = colors.muted.copy(alpha = 0.75f),
                    )
                }
            }

            Spacer(Modifier.height(4.dp))

            // Scrollable lower Chats window (up to ~10 sessions visible at once)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 120.dp, max = 360.dp),
            ) {
                if (filteredChats.isEmpty()) {
                    Text(
                        text = if (searchQuery.isNotBlank()) "No matching chats." else "Your conversations appear here.",
                        fontFamily = JakartaFont,
                        fontSize = 12.sp,
                        color = colors.muted.copy(alpha = 0.75f),
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                    )
                } else {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        items(filteredChats, key = { it.id }) { chat ->
                            val active = (currentRoute as? AppRoute.Chat)?.conversationId == chat.id
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(36.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(if (active) colors.elevated else Color.Transparent)
                                    .clickable {
                                        onSelectChat(chat.id)
                                        onCloseDrawer()
                                    }
                                    .padding(start = 12.dp, end = 4.dp),
                            ) {
                                Text(
                                    text = chat.title,
                                    fontFamily = JakartaFont,
                                    fontWeight = if (active) FontWeight.Medium else FontWeight.Normal,
                                    fontSize = 13.sp,
                                    color = if (active) colors.ink else colors.muted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Box(
                                    contentAlignment = Alignment.Center,
                                    modifier = Modifier
                                        .size(28.dp)
                                        .clip(CircleShape)
                                        .clickable { onRenameChat(chat) },
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Edit,
                                        contentDescription = "Rename ${chat.title}",
                                        tint = colors.muted.copy(alpha = 0.7f),
                                        modifier = Modifier.size(14.dp),
                                    )
                                }
                                Box(
                                    contentAlignment = Alignment.Center,
                                    modifier = Modifier
                                        .size(28.dp)
                                        .clip(CircleShape)
                                        .clickable { onDeleteChat(chat) },
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.DeleteOutline,
                                        contentDescription = "Delete ${chat.title}",
                                        tint = colors.muted.copy(alpha = 0.7f),
                                        modifier = Modifier.size(15.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DrawerNavRow(
    icon: ImageVector,
    label: String,
    active: Boolean,
    onClick: () -> Unit,
) {
    val colors = LocalPantheonColors.current
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(999.dp))
            .background(if (active) colors.elevated else Color.Transparent)
            .clickable { onClick() }
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = if (active) colors.ink else colors.muted,
            modifier = Modifier.size(18.dp),
        )
        Spacer(Modifier.width(12.dp))
        Text(
            text = label,
            fontFamily = JakartaFont,
            fontWeight = if (active) FontWeight.Medium else FontWeight.Normal,
            fontSize = 14.sp,
            color = if (active) colors.ink else colors.muted,
        )
    }
}

@Composable
fun DeleteChatConfirmDialog(
    chat: ConversationDto,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    val colors = LocalPantheonColors.current
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.elevated,
        titleContentColor = colors.ink,
        textContentColor = colors.muted,
        title = {
            Text(
                text = "Delete this chat?",
                fontFamily = NewsreaderFont,
                fontSize = 21.sp,
                color = colors.ink,
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "“${chat.title}”",
                    fontFamily = JakartaFont,
                    fontWeight = FontWeight.Medium,
                    fontSize = 14.sp,
                    color = colors.ink,
                )
                Text(
                    text = "This removes the chat from your active Chats list. A permanent copy stays safely stored in your laptop's Pantheon Archive (restorable anytime in Settings).",
                    fontFamily = JakartaFont,
                    fontSize = 12.5.sp,
                    lineHeight = 18.sp,
                    color = colors.muted,
                )
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = colors.muted, fontFamily = JakartaFont)
            }
        },
        confirmButton = {
            TextButton(onClick = onConfirm) {
                Text(
                    "Delete chat",
                    color = colors.danger,
                    fontFamily = JakartaFont,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        },
    )
}

@Composable
fun RenameChatDialog(
    chat: ConversationDto,
    onDismiss: () -> Unit,
    onCommit: (String) -> Unit,
) {
    val colors = LocalPantheonColors.current
    var draft by remember(chat.id) { mutableStateOf(chat.title) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.elevated,
        title = {
            Text(
                text = "Rename chat",
                fontFamily = NewsreaderFont,
                fontSize = 20.sp,
                color = colors.ink,
            )
        },
        text = {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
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
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = colors.muted, fontFamily = JakartaFont)
            }
        },
        confirmButton = {
            TextButton(
                enabled = draft.isNotBlank(),
                onClick = { onCommit(draft) },
            ) {
                Text(
                    "Save",
                    color = colors.brass,
                    fontFamily = JakartaFont,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        },
    )
}
