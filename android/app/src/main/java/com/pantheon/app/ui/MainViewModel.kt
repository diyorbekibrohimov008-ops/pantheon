package com.pantheon.app.ui

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.pantheon.app.data.AppPrefs
import com.pantheon.app.data.ArchiveSummaryDto
import com.pantheon.app.data.AttachmentDto
import com.pantheon.app.data.CacheStore
import com.pantheon.app.data.ChatStreamEvent
import com.pantheon.app.data.ConversationDto
import com.pantheon.app.data.DEFAULT_MODEL_PRESETS
import com.pantheon.app.data.FieldDefDto
import com.pantheon.app.data.FileParser
import com.pantheon.app.data.INITIAL_PLACEHOLDER_QUOTE
import com.pantheon.app.data.MobileChatRequest
import com.pantheon.app.data.ModelPresetDto
import com.pantheon.app.data.OllamaStatusDto
import com.pantheon.app.data.PantheonApi
import com.pantheon.app.data.PantheonDatabase
import com.pantheon.app.data.PassageDto
import com.pantheon.app.data.PersonaQuoteDto
import com.pantheon.app.data.PersonaSummaryDto
import com.pantheon.app.data.PrefsStore
import com.pantheon.app.data.StoredTurnDto
import com.pantheon.app.voice.VoiceManager
import com.pantheon.app.voice.VoiceStatus
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.sse.EventSource
import java.util.UUID

sealed class AppRoute {
    data object Home : AppRoute()
    data class Chat(val conversationId: String) : AppRoute()
    data object Library : AppRoute()
    data object Settings : AppRoute()
}

data class PantheonUiState(
    val route: AppRoute = AppRoute.Home,
    val prefs: AppPrefs = AppPrefs(),
    val themeTransitionTrigger: Int = 0,
    val connected: Boolean = false,
    val connecting: Boolean = false,
    val connectionMessage: String? = null,
    val ollamaStatus: OllamaStatusDto = OllamaStatusDto(),
    val archiveDir: String = "",
    val models: List<ModelPresetDto> = DEFAULT_MODEL_PRESETS,
    val fields: List<FieldDefDto> = emptyList(),
    val personas: List<PersonaSummaryDto> = emptyList(),
    val quotePool: List<PersonaQuoteDto> = emptyList(),
    val currentQuote: PersonaQuoteDto = INITIAL_PLACEHOLDER_QUOTE,
    val selectedHomePersona: PersonaSummaryDto? = null,
    val chats: List<ConversationDto> = emptyList(),
    val archivedItems: List<ArchiveSummaryDto> = emptyList(),
    val activeConversation: ConversationDto? = null,
    val generating: Boolean = false,
    val statusNote: String? = null,
    val chatError: String? = null,
    val pendingDeleteChat: ConversationDto? = null,
    val renamingChat: ConversationDto? = null,
    val activeCitations: Pair<String, List<PassageDto>>? = null,
    val askAnotherTurnIndex: Int? = null,
    val voiceStatus: VoiceStatus = VoiceStatus.Idle,
    val voiceError: String? = null,
    val speakReplies: Boolean = false,
    val archiveActionMessage: String? = null,
)

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val prefsStore = PrefsStore(application)
    private val db = PantheonDatabase.get(application)
    private val api = PantheonApi()
    private val store = CacheStore(db.dao(), api)
    val voice = VoiceManager(application)

    private val _state = MutableStateFlow(PantheonUiState())
    val state: StateFlow<PantheonUiState> = _state.asStateFlow()

    private var activeEventSource: EventSource? = null
    private var initialServerSynced = false

    init {
        viewModelScope.launch {
            val cachedBoot = store.loadBootstrap()
            val cachedQuotes = store.loadQuotes()
            val cachedChats = store.loadChats()
            val cachedArch = store.loadArchiveSummary()

            _state.update { s ->
                s.copy(
                    fields = cachedBoot?.fields ?: s.fields,
                    personas = cachedBoot?.personas ?: s.personas,
                    models = cachedBoot?.models?.takeIf { it.isNotEmpty() } ?: s.models,
                    archiveDir = cachedBoot?.archiveDir ?: cachedArch?.archiveDir ?: "",
                    quotePool = cachedQuotes,
                    currentQuote = store.pickRandomQuote(cachedQuotes),
                    chats = cachedChats,
                    archivedItems = cachedArch?.items ?: emptyList(),
                )
            }
        }

        viewModelScope.launch {
            prefsStore.prefsFlow.collect { prefs ->
                _state.update { it.copy(prefs = prefs) }
                if (!initialServerSynced && prefs.serverUrl.isNotBlank()) {
                    initialServerSynced = true
                    refreshFromServer(prefs.serverUrl, prefs.accessToken)
                }
            }
        }

        viewModelScope.launch {
            voice.status.collect { vs ->
                _state.update { it.copy(voiceStatus = vs) }
            }
        }

        viewModelScope.launch {
            voice.error.collect { ve ->
                _state.update { it.copy(voiceError = ve) }
            }
        }
    }

    override fun onCleared() {
        stopGeneration()
        voice.release()
        super.onCleared()
    }

    fun toggleTheme() {
        val nextDark = !_state.value.prefs.darkTheme
        _state.update { it.copy(themeTransitionTrigger = it.themeTransitionTrigger + 1) }
        viewModelScope.launch {
            prefsStore.setDarkTheme(nextDark)
        }
    }

    fun navigateHome(rollFreshQuote: Boolean = true) {
        stopGeneration()
        voice.stopSpeaking()
        _state.update { s ->
            s.copy(
                route = AppRoute.Home,
                activeConversation = null,
                selectedHomePersona = null,
                chatError = null,
                statusNote = null,
                currentQuote = if (rollFreshQuote) store.pickRandomQuote(s.quotePool) else s.currentQuote,
            )
        }
    }

    fun navigateLibrary() {
        stopGeneration()
        _state.update { it.copy(route = AppRoute.Library, chatError = null) }
    }

    fun navigateSettings() {
        stopGeneration()
        _state.update { it.copy(route = AppRoute.Settings, archiveActionMessage = null) }
        val p = _state.value.prefs
        if (p.serverUrl.isNotBlank()) {
            refreshFromServer(p.serverUrl, p.accessToken)
        }
    }

    fun openConversation(conversationId: String) {
        stopGeneration()
        voice.stopSpeaking()
        viewModelScope.launch {
            val local = store.loadChat(conversationId)
            val fallback = _state.value.chats.find { it.id == conversationId }
            val chosen = local ?: fallback
            _state.update {
                it.copy(
                    route = AppRoute.Chat(conversationId),
                    activeConversation = chosen,
                    chatError = null,
                    statusNote = null,
                )
            }
            val p = _state.value.prefs
            if (p.serverUrl.isNotBlank() && (chosen == null || chosen.turns.isEmpty())) {
                runCatching {
                    api.getArchivedConversation(p.serverUrl, p.accessToken, conversationId)
                }.getOrNull()?.let { remote ->
                    store.upsertChat(remote)
                    val all = store.loadChats()
                    _state.update { st ->
                        st.copy(
                            chats = all,
                            activeConversation = if ((st.route as? AppRoute.Chat)?.conversationId == conversationId) remote else st.activeConversation,
                        )
                    }
                }
            }
        }
    }

    fun selectHomePersona(persona: PersonaSummaryDto?) {
        _state.update { it.copy(selectedHomePersona = persona) }
    }

    fun pinAuthorFromQuote() {
        val pid = _state.value.currentQuote.personaId
        if (pid.isBlank()) return
        val found = _state.value.personas.find { it.id == pid } ?: return
        _state.update { it.copy(selectedHomePersona = found) }
    }

    fun openPersonaChat(persona: PersonaSummaryDto) {
        stopGeneration()
        val id = UUID.randomUUID().toString()
        val conv = ConversationDto(
            id = id,
            title = "Conversation with ${persona.shortName}",
            mode = "fixed",
            fixedPersonaId = persona.id,
            turns = emptyList(),
            updatedAt = System.currentTimeMillis(),
        )
        viewModelScope.launch {
            store.upsertChat(conv)
            val updatedList = store.loadChats()
            _state.update {
                it.copy(
                    chats = updatedList,
                    activeConversation = conv,
                    route = AppRoute.Chat(id),
                    chatError = null,
                )
            }
        }
    }

    fun saveServerAndTest(url: String, token: String) {
        viewModelScope.launch {
            prefsStore.updateServer(url, token)
            val clean = url.trim().trimEnd('/')
            if (clean.isBlank()) {
                _state.update {
                    it.copy(connected = false, connectionMessage = "Enter your laptop's Tailscale or Wi-Fi URL.")
                }
                return@launch
            }
            refreshFromServer(clean, token.trim())
        }
    }

    fun refreshFromServer(
        baseUrl: String = _state.value.prefs.serverUrl,
        token: String = _state.value.prefs.accessToken,
    ) {
        if (baseUrl.isBlank()) {
            _state.update { it.copy(connected = false, connectionMessage = "Server URL not configured yet.") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(connecting = true, connectionMessage = null) }
            try {
                val boot = api.bootstrap(baseUrl, token)
                store.saveBootstrap(boot)

                val quotes = runCatching { api.fetchQuotes(baseUrl, token) }
                    .getOrNull()
                    ?.takeIf { it.isNotEmpty() }
                    ?: _state.value.quotePool
                if (quotes.isNotEmpty()) {
                    store.saveQuotes(quotes)
                }

                val (syncedChats, archiveList) = store.refreshFromLaptop(baseUrl, token)

                val loadedMsg = when {
                    !boot.ollama.reachable -> "Connected to laptop (Ollama idle — Direct Library ready)"
                    boot.ollama.loadedModels.isNotEmpty() -> "Connected · RTX GPU: ${boot.ollama.loadedModels.first()}"
                    else -> "Connected · Laptop Ollama ready"
                }

                _state.update { s ->
                    val needsQuote = s.currentQuote.personaId.isBlank() && quotes.isNotEmpty()
                    val activeId = (s.route as? AppRoute.Chat)?.conversationId
                    val refreshedActive = activeId?.let { id -> syncedChats.find { it.id == id } } ?: s.activeConversation
                    s.copy(
                        connected = true,
                        connecting = false,
                        connectionMessage = loadedMsg,
                        ollamaStatus = boot.ollama,
                        archiveDir = boot.archiveDir,
                        models = boot.models.takeIf { it.isNotEmpty() } ?: s.models,
                        fields = boot.fields,
                        personas = boot.personas,
                        quotePool = quotes,
                        currentQuote = if (needsQuote) store.pickRandomQuote(quotes) else s.currentQuote,
                        chats = syncedChats,
                        archivedItems = archiveList.items,
                        activeConversation = refreshedActive,
                    )
                }
            } catch (e: Exception) {
                _state.update {
                    it.copy(
                        connected = false,
                        connecting = false,
                        connectionMessage = e.message ?: "Laptop unreachable",
                    )
                }
            }
        }
    }

    fun selectModel(backend: String, modelId: String) {
        viewModelScope.launch {
            prefsStore.updateModel(backend, modelId)
            val p = _state.value.prefs
            if (p.serverUrl.isNotBlank() && _state.value.connected) {
                runCatching {
                    api.switchModel(
                        baseUrl = p.serverUrl,
                        token = p.accessToken,
                        model = if (backend == "direct") modelId else "",
                        prewarm = false,
                    )
                }
            }
        }
    }

    fun setThinkFirst(enabled: Boolean) {
        viewModelScope.launch {
            prefsStore.setThinkFirst(enabled)
        }
    }

    fun setSpeakReplies(enabled: Boolean) {
        if (!enabled) voice.stopSpeaking()
        _state.update { it.copy(speakReplies = enabled) }
    }

    fun startVoiceInput(onTranscript: (String) -> Unit) {
        voice.startListening(onTranscript)
    }

    fun stopVoice() {
        voice.stopListening()
        voice.stopSpeaking()
    }

    suspend fun parseLocalAttachment(uri: Uri): Result<AttachmentDto> = withContext(Dispatchers.IO) {
        runCatching {
            FileParser.parseUri(getApplication<Application>().contentResolver, uri)
        }
    }

    fun startNewChatAndSend(text: String, attachments: List<AttachmentDto> = emptyList()) {
        val pinned = _state.value.selectedHomePersona
        val id = UUID.randomUUID().toString()
        val conv = ConversationDto(
            id = id,
            title = "New chat",
            mode = if (pinned != null) "fixed" else "auto",
            fixedPersonaId = pinned?.id,
            turns = emptyList(),
            updatedAt = System.currentTimeMillis(),
        )
        _state.update {
            it.copy(
                activeConversation = conv,
                route = AppRoute.Chat(id),
                selectedHomePersona = null,
                chatError = null,
            )
        }
        sendMessageInActiveChat(text, attachments = attachments, baseConversation = conv)
    }

    fun sendMessageInActiveChat(
        text: String,
        attachments: List<AttachmentDto> = emptyList(),
        overridePersonaId: String? = null,
        baseConversation: ConversationDto? = null,
        spoken: Boolean = false,
    ) {
        val current = baseConversation ?: _state.value.activeConversation ?: return
        if (_state.value.generating) return

        val prefs = _state.value.prefs
        if (prefs.serverUrl.isBlank()) {
            _state.update {
                it.copy(chatError = "Laptop URL not set yet — open Settings to connect your home laptop.")
            }
            return
        }

        val finalMessage = text.trim().ifEmpty {
            "Please read the attached file and share your perspective."
        }
        val priorTurns = current.turns
        val userTurn = StoredTurnDto(
            role = "user",
            content = finalMessage,
            attachments = attachments.takeIf { it.isNotEmpty() },
        )
        val placeholderAssistant = StoredTurnDto(
            role = "assistant",
            personaId = overridePersonaId ?: if (current.mode == "fixed") current.fixedPersonaId else null,
            content = "",
        )
        val nextTurns = if (overridePersonaId != null) {
            priorTurns + placeholderAssistant
        } else {
            priorTurns + userTurn + placeholderAssistant
        }
        val assistantIdx = nextTurns.lastIndex
        val optimistic = current.copy(turns = nextTurns, updatedAt = System.currentTimeMillis())

        _state.update {
            it.copy(
                activeConversation = optimistic,
                generating = true,
                chatError = null,
                statusNote = "Consulting primary sources…",
            )
        }

        val reqPayload = MobileChatRequest(
            conversationId = current.id,
            mode = current.mode,
            fixedPersonaId = current.fixedPersonaId,
            overridePersonaId = overridePersonaId,
            title = current.title,
            titleCustomized = current.titleCustomized == true,
            turns = priorTurns,
            message = finalMessage,
            attachments = attachments.takeIf { it.isNotEmpty() },
            backend = prefs.backend,
            model = prefs.modelId,
            thinkFirst = prefs.thinkFirst,
            voice = spoken || _state.value.speakReplies,
        )

        val streamBuf = StringBuilder()
        activeEventSource?.cancel()
        activeEventSource = api.streamChat(
            baseUrl = prefs.serverUrl,
            token = prefs.accessToken,
            requestPayload = reqPayload,
            onEvent = { ev ->
                when (ev) {
                    is ChatStreamEvent.Route -> {
                        _state.update { s ->
                            val c = s.activeConversation ?: return@update s
                            if (c.id != current.id || assistantIdx !in c.turns.indices) return@update s
                            val copy = c.turns.toMutableList()
                            copy[assistantIdx] = copy[assistantIdx].copy(
                                personaId = ev.personaId,
                                routeReason = ev.reason.ifBlank { null },
                            )
                            s.copy(
                                activeConversation = c.copy(turns = copy),
                                statusNote = null,
                            )
                        }
                    }

                    is ChatStreamEvent.Token -> {
                        streamBuf.append(ev.text)
                        val textNow = streamBuf.toString()
                        _state.update { s ->
                            val c = s.activeConversation ?: return@update s
                            if (c.id != current.id || assistantIdx !in c.turns.indices) return@update s
                            val copy = c.turns.toMutableList()
                            copy[assistantIdx] = copy[assistantIdx].copy(content = textNow)
                            s.copy(activeConversation = c.copy(turns = copy), statusNote = null)
                        }
                    }

                    is ChatStreamEvent.Sources -> {
                        _state.update { s ->
                            val c = s.activeConversation ?: return@update s
                            if (c.id != current.id || assistantIdx !in c.turns.indices) return@update s
                            val copy = c.turns.toMutableList()
                            copy[assistantIdx] = copy[assistantIdx].copy(
                                sources = ev.sources,
                                libraryMissing = ev.libraryMissing.takeIf { it },
                            )
                            s.copy(activeConversation = c.copy(turns = copy))
                        }
                    }

                    is ChatStreamEvent.Done -> {
                        viewModelScope.launch {
                            store.upsertChat(ev.conversation)
                            val updatedChats = store.loadChats()
                            _state.update { s ->
                                val viewingSame = s.activeConversation?.id == ev.conversation.id
                                s.copy(
                                    connected = true,
                                    chats = updatedChats,
                                    activeConversation = if (viewingSame) ev.conversation else s.activeConversation,
                                    generating = false,
                                    statusNote = null,
                                )
                            }
                            if (spoken || _state.value.speakReplies) {
                                voice.speak(ev.reply.content)
                            }
                        }
                    }

                    is ChatStreamEvent.Error -> {
                        _state.update { s ->
                            val c = s.activeConversation
                            val cleaned = if (c != null && c.id == current.id &&
                                assistantIdx in c.turns.indices && c.turns[assistantIdx].content.isBlank()
                            ) {
                                c.copy(turns = c.turns.take(assistantIdx))
                            } else c
                            s.copy(
                                activeConversation = cleaned,
                                generating = false,
                                statusNote = null,
                                chatError = ev.message,
                            )
                        }
                    }
                }
            },
            onClosed = {
                activeEventSource = null
                _state.update { it.copy(generating = false, statusNote = null) }
            },
        )
    }

    fun stopGeneration() {
        activeEventSource?.cancel()
        activeEventSource = null
        _state.update { it.copy(generating = false, statusNote = null) }
    }

    fun editUserTurnAndRestart(turnIndex: Int, newText: String, attachments: List<AttachmentDto>?) {
        val conv = _state.value.activeConversation ?: return
        if (_state.value.generating) return
        val safeIdx = turnIndex.coerceIn(0, conv.turns.size)
        val truncated = conv.copy(
            turns = conv.turns.take(safeIdx),
            updatedAt = System.currentTimeMillis(),
        )
        sendMessageInActiveChat(
            text = newText,
            attachments = attachments ?: emptyList(),
            baseConversation = truncated,
        )
    }

    fun askAnotherPersonaForTurn(assistantTurnIndex: Int, otherPersonaId: String) {
        val conv = _state.value.activeConversation ?: return
        if (_state.value.generating) return
        var userTurn: StoredTurnDto? = null
        for (i in (assistantTurnIndex - 1) downTo 0) {
            if (conv.turns.getOrNull(i)?.role == "user") {
                userTurn = conv.turns[i]
                break
            }
        }
        val target = userTurn ?: return
        sendMessageInActiveChat(
            text = target.content,
            attachments = target.attachments ?: emptyList(),
            overridePersonaId = otherPersonaId,
        )
    }

    fun requestRename(chat: ConversationDto?) {
        _state.update { it.copy(renamingChat = chat) }
    }

    fun commitRename(chat: ConversationDto, rawNewTitle: String) {
        val cleaned = rawNewTitle.trim().take(120)
        _state.update { it.copy(renamingChat = null) }
        if (cleaned.isEmpty()) return
        val prefs = _state.value.prefs
        if (!_state.value.connected || prefs.serverUrl.isBlank()) {
            _state.update { it.copy(chatError = "Laptop offline — reconnect to rename chats.") }
            return
        }
        val updated = chat.copy(
            title = cleaned,
            titleCustomized = true,
            updatedAt = System.currentTimeMillis(),
        )
        viewModelScope.launch {
            try {
                api.upsertConversation(prefs.serverUrl, prefs.accessToken, updated)
                store.upsertChat(updated)
                val all = store.loadChats()
                _state.update { s ->
                    s.copy(
                        chats = all,
                        activeConversation = if (s.activeConversation?.id == updated.id) updated else s.activeConversation,
                    )
                }
            } catch (e: Exception) {
                _state.update { it.copy(chatError = e.message ?: "Could not rename chat") }
            }
        }
    }

    fun requestDelete(chat: ConversationDto?) {
        _state.update { it.copy(pendingDeleteChat = chat) }
    }

    fun confirmDelete() {
        val target = _state.value.pendingDeleteChat ?: return
        _state.update { it.copy(pendingDeleteChat = null) }
        val prefs = _state.value.prefs
        if (!_state.value.connected || prefs.serverUrl.isBlank()) {
            _state.update { it.copy(chatError = "Laptop offline — reconnect to delete chats.") }
            return
        }
        viewModelScope.launch {
            try {
                api.markDeleted(prefs.serverUrl, prefs.accessToken, target.id)
                store.deleteChat(target.id)
                val all = store.loadChats()
                val wasActive = _state.value.activeConversation?.id == target.id
                _state.update { s ->
                    s.copy(
                        chats = all,
                        activeConversation = if (wasActive) null else s.activeConversation,
                        route = if (wasActive) AppRoute.Home else s.route,
                    )
                }
                refreshFromServer(prefs.serverUrl, prefs.accessToken)
            } catch (e: Exception) {
                _state.update { it.copy(chatError = e.message ?: "Could not delete chat") }
            }
        }
    }

    fun restoreArchivedChat(id: String) {
        val prefs = _state.value.prefs
        if (prefs.serverUrl.isBlank()) return
        viewModelScope.launch {
            try {
                val restored = api.restoreArchived(prefs.serverUrl, prefs.accessToken, id)
                if (restored != null) {
                    store.upsertChat(restored)
                    val (all, arch) = store.refreshFromLaptop(prefs.serverUrl, prefs.accessToken)
                    _state.update {
                        it.copy(
                            chats = all,
                            archivedItems = arch.items,
                            archiveActionMessage = "Restored “${restored.title}” back to Chats.",
                        )
                    }
                }
            } catch (e: Exception) {
                _state.update { it.copy(archiveActionMessage = e.message ?: "Restore failed") }
            }
        }
    }

    fun openCitations(speakerName: String, sources: List<PassageDto>) {
        _state.update { it.copy(activeCitations = speakerName to sources) }
    }

    fun closeCitations() {
        _state.update { it.copy(activeCitations = null) }
    }

    fun openAskAnother(assistantTurnIndex: Int) {
        _state.update { it.copy(askAnotherTurnIndex = assistantTurnIndex) }
    }

    fun closeAskAnother() {
        _state.update { it.copy(askAnotherTurnIndex = null) }
    }

    fun dismissError() {
        _state.update { it.copy(chatError = null) }
    }

    fun personaDisplayName(id: String?): String {
        if (id.isNullOrBlank()) return "Thinker"
        return _state.value.personas.find { it.id == id }?.name ?: id
    }
}
