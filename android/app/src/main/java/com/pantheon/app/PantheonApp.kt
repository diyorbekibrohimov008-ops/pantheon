package com.pantheon.app

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.pantheon.app.data.AttachmentDto
import com.pantheon.app.theme.PantheonTheme
import com.pantheon.app.theme.ThemeHorizonLightbar
import com.pantheon.app.ui.AppRoute
import com.pantheon.app.ui.MainViewModel
import com.pantheon.app.ui.components.CitationsSheet
import com.pantheon.app.ui.components.DeleteChatConfirmDialog
import com.pantheon.app.ui.components.MindPickerSheet
import com.pantheon.app.ui.components.PantheonDrawerContent
import com.pantheon.app.ui.components.RenameChatDialog
import com.pantheon.app.ui.screens.ChatScreen
import com.pantheon.app.ui.screens.HomeScreen
import com.pantheon.app.ui.screens.LibraryScreen
import com.pantheon.app.ui.screens.SettingsScreen
import com.pantheon.app.voice.VoiceStatus
import kotlinx.coroutines.launch

@Composable
fun PantheonApp(
    viewModel: MainViewModel,
    onSystemBarThemeChange: (Boolean) -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    val pendingAttachments = remember { mutableStateListOf<AttachmentDto>() }

    onSystemBarThemeChange(state.prefs.darkTheme)

    val filePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments(),
    ) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            for (uri in uris.take(6)) {
                val res = viewModel.parseLocalAttachment(uri)
                res.onSuccess { att ->
                    if (pendingAttachments.size < 8) {
                        pendingAttachments.add(att)
                    }
                }
            }
        }
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            viewModel.startVoiceInput { spoken ->
                viewModel.sendMessageInActiveChat(spoken, spoken = true)
            }
        }
    }

    fun triggerVoiceMic() {
        if (state.voiceStatus == VoiceStatus.Listening) {
            viewModel.stopVoice()
            return
        }
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            viewModel.startVoiceInput { spoken ->
                viewModel.sendMessageInActiveChat(spoken, spoken = true)
            }
        } else {
            micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    BackHandler(enabled = drawerState.isOpen || state.route !is AppRoute.Home) {
        when {
            drawerState.isOpen -> scope.launch { drawerState.close() }
            state.route !is AppRoute.Home -> viewModel.navigateHome(rollFreshQuote = false)
        }
    }

    PantheonTheme(darkTheme = state.prefs.darkTheme) {
        Box(modifier = Modifier.fillMaxSize()) {
            ModalNavigationDrawer(
                drawerState = drawerState,
                drawerContent = {
                    PantheonDrawerContent(
                        currentRoute = state.route,
                        darkTheme = state.prefs.darkTheme,
                        chats = state.chats,
                        onCloseDrawer = { scope.launch { drawerState.close() } },
                        onToggleTheme = { viewModel.toggleTheme() },
                        onNewChat = {
                            pendingAttachments.clear()
                            viewModel.navigateHome(rollFreshQuote = true)
                        },
                        onOpenLibrary = { viewModel.navigateLibrary() },
                        onOpenSettings = { viewModel.navigateSettings() },
                        onSelectChat = { id ->
                            pendingAttachments.clear()
                            viewModel.openConversation(id)
                        },
                        onRenameChat = { viewModel.requestRename(it) },
                        onDeleteChat = { viewModel.requestDelete(it) },
                    )
                },
            ) {
                when (state.route) {
                    is AppRoute.Home -> {
                        HomeScreen(
                            state = state,
                            attachments = pendingAttachments,
                            onOpenDrawer = { scope.launch { drawerState.open() } },
                            onOpenSettings = { viewModel.navigateSettings() },
                            onAttachClick = { filePickerLauncher.launch(arrayOf("*/*")) },
                            onRemoveAttachment = { id -> pendingAttachments.removeAll { it.id == id } },
                            onSelectPersona = { viewModel.selectHomePersona(it) },
                            onPinQuoteAuthor = { viewModel.pinAuthorFromQuote() },
                            onSelectModel = { b, m -> viewModel.selectModel(b, m) },
                            onSend = { text ->
                                val files = pendingAttachments.toList()
                                pendingAttachments.clear()
                                viewModel.startNewChatAndSend(text, files)
                            },
                        )
                    }

                    is AppRoute.Chat -> {
                        ChatScreen(
                            state = state,
                            attachments = pendingAttachments,
                            onOpenDrawer = { scope.launch { drawerState.open() } },
                            onAttachClick = { filePickerLauncher.launch(arrayOf("*/*")) },
                            onRemoveAttachment = { id -> pendingAttachments.removeAll { it.id == id } },
                            onSelectModel = { b, m -> viewModel.selectModel(b, m) },
                            onToggleSpeakReplies = { viewModel.setSpeakReplies(!state.speakReplies) },
                            onMicClick = { triggerVoiceMic() },
                            onSend = { text ->
                                val files = pendingAttachments.toList()
                                pendingAttachments.clear()
                                viewModel.sendMessageInActiveChat(text, attachments = files)
                            },
                            onStop = { viewModel.stopGeneration() },
                            onEditTurn = { idx, newText, atts ->
                                viewModel.editUserTurnAndRestart(idx, newText, atts)
                            },
                            onOpenCitations = { name, srcs -> viewModel.openCitations(name, srcs) },
                            onOpenAskAnother = { idx -> viewModel.openAskAnother(idx) },
                            onDismissError = { viewModel.dismissError() },
                            personaDisplayName = { viewModel.personaDisplayName(it) },
                        )
                    }

                    is AppRoute.Library -> {
                        LibraryScreen(
                            state = state,
                            onOpenDrawer = { scope.launch { drawerState.open() } },
                            onOpenSettings = { viewModel.navigateSettings() },
                            onSelectPersona = { persona ->
                                pendingAttachments.clear()
                                viewModel.openPersonaChat(persona)
                            },
                        )
                    }

                    is AppRoute.Settings -> {
                        SettingsScreen(
                            state = state,
                            onOpenDrawer = { scope.launch { drawerState.open() } },
                            onSaveServer = { u, t -> viewModel.saveServerAndTest(u, t) },
                            onSelectModel = { b, m -> viewModel.selectModel(b, m) },
                            onSetThinkFirst = { viewModel.setThinkFirst(it) },
                            onRestoreArchived = { viewModel.restoreArchivedChat(it) },
                        )
                    }
                }
            }

            // Signature top-edge antique-brass horizon sweep during Light/Dark switch
            ThemeHorizonLightbar(
                triggerKey = state.themeTransitionTrigger,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .statusBarsPadding(),
            )
        }

        // Confirmation dialog before deleting any chat
        state.pendingDeleteChat?.let { target ->
            DeleteChatConfirmDialog(
                chat = target,
                onDismiss = { viewModel.requestDelete(null) },
                onConfirm = { viewModel.confirmDelete() },
            )
        }

        // Rename dialog
        state.renamingChat?.let { target ->
            RenameChatDialog(
                chat = target,
                onDismiss = { viewModel.requestRename(null) },
                onCommit = { newTitle -> viewModel.commitRename(target, newTitle) },
            )
        }

        // Primary-source citations bottom sheet
        state.activeCitations?.let { (speakerName, passages) ->
            CitationsSheet(
                speakerName = speakerName,
                passages = passages,
                onDismiss = { viewModel.closeCitations() },
            )
        }

        // Ask another thinker bottom sheet
        state.askAnotherTurnIndex?.let { turnIdx ->
            val currentSpeakerId = state.activeConversation?.turns?.getOrNull(turnIdx)?.personaId
            MindPickerSheet(
                title = "Re-answer as another thinker",
                personas = state.personas.filter { it.id != currentSpeakerId },
                selectedPersonaId = null,
                showAutoRouteOption = false,
                onSelect = { chosen ->
                    if (chosen != null) {
                        viewModel.askAnotherPersonaForTurn(turnIdx, chosen.id)
                    }
                },
                onDismiss = { viewModel.closeAskAnother() },
            )
        }
    }
}
