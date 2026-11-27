package com.pantheon.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import java.io.IOException
import java.util.concurrent.TimeUnit

sealed class ChatStreamEvent {
    data class Route(val personaId: String, val personaName: String, val reason: String) : ChatStreamEvent()
    data class Token(val text: String) : ChatStreamEvent()
    data class Sources(val sources: List<PassageDto>, val libraryMissing: Boolean) : ChatStreamEvent()
    data class Done(val conversation: ConversationDto, val reply: StoredTurnDto) : ChatStreamEvent()
    data class Error(val message: String) : ChatStreamEvent()
}

class PantheonApi {
    val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }

    private val shortClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val streamClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    private fun buildRequest(baseUrl: String, path: String, token: String): Request.Builder {
        val cleanBase = baseUrl.trim().trimEnd('/')
        val builder = Request.Builder().url("$cleanBase$path")
        if (token.isNotBlank()) {
            builder.header("Authorization", "Bearer ${token.trim()}")
        }
        return builder
    }

    suspend fun bootstrap(baseUrl: String, token: String): BootstrapResponse = withContext(Dispatchers.IO) {
        val req = buildRequest(baseUrl, "/api/mobile/bootstrap", token).get().build()
        shortClient.newCall(req).execute().use { res ->
            if (res.code == 401) throw IOException("Unauthorized — check your Access Token in Settings.")
            if (!res.isSuccessful) throw IOException("Server returned HTTP ${res.code}")
            val body = res.body?.string() ?: throw IOException("Empty bootstrap response")
            json.decodeFromString(BootstrapResponse.serializer(), body)
        }
    }

    suspend fun fetchQuotes(baseUrl: String, token: String): List<PersonaQuoteDto> = withContext(Dispatchers.IO) {
        val req = buildRequest(baseUrl, "/api/quotes", token).get().build()
        shortClient.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw IOException("HTTP ${res.code}")
            val body = res.body?.string() ?: "[]"
            json.decodeFromString<List<PersonaQuoteDto>>(body)
        }
    }

    suspend fun listArchive(baseUrl: String, token: String): ArchiveListResponse = withContext(Dispatchers.IO) {
        val req = buildRequest(baseUrl, "/api/archive", token).get().build()
        shortClient.newCall(req).execute().use { res ->
            if (res.code == 401) throw IOException("Unauthorized — check your Access Token.")
            if (!res.isSuccessful) throw IOException("HTTP ${res.code}")
            val body = res.body?.string() ?: "{}"
            json.decodeFromString(ArchiveListResponse.serializer(), body)
        }
    }

    suspend fun getArchivedConversation(
        baseUrl: String,
        token: String,
        id: String,
    ): ConversationDto? = withContext(Dispatchers.IO) {
        val req = buildRequest(baseUrl, "/api/archive?id=$id", token).get().build()
        shortClient.newCall(req).execute().use { res ->
            if (res.code == 404) return@withContext null
            if (!res.isSuccessful) throw IOException("HTTP ${res.code}")
            val body = res.body?.string() ?: return@withContext null
            json.decodeFromString(ConversationDto.serializer(), body)
        }
    }

    suspend fun upsertConversation(
        baseUrl: String,
        token: String,
        conversation: ConversationDto,
    ) = withContext(Dispatchers.IO) {
        val payload = json.encodeToString(
            ArchiveActionRequest(action = "upsert", conversation = conversation),
        )
        val req = buildRequest(baseUrl, "/api/archive", token)
            .post(payload.toRequestBody(jsonMedia))
            .build()
        shortClient.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw IOException("Failed to save chat (HTTP ${res.code})")
        }
    }

    suspend fun markDeleted(baseUrl: String, token: String, id: String) = withContext(Dispatchers.IO) {
        val payload = json.encodeToString(ArchiveActionRequest(action = "markDeleted", id = id))
        val req = buildRequest(baseUrl, "/api/archive", token)
            .post(payload.toRequestBody(jsonMedia))
            .build()
        shortClient.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw IOException("Failed to delete chat (HTTP ${res.code})")
        }
    }

    suspend fun restoreArchived(
        baseUrl: String,
        token: String,
        id: String,
    ): ConversationDto? = withContext(Dispatchers.IO) {
        val payload = json.encodeToString(ArchiveActionRequest(action = "restore", id = id))
        val req = buildRequest(baseUrl, "/api/archive", token)
            .post(payload.toRequestBody(jsonMedia))
            .build()
        shortClient.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw IOException("Failed to restore chat (HTTP ${res.code})")
            val body = res.body?.string() ?: return@withContext null
            json.decodeFromString(ArchiveRestoreResponse.serializer(), body).conversation
        }
    }

    suspend fun switchModel(
        baseUrl: String,
        token: String,
        model: String,
        prewarm: Boolean = false,
    ) = withContext(Dispatchers.IO) {
        val payload = json.encodeToString(ModelSwitchRequest(model = model, prewarm = prewarm))
        val req = buildRequest(baseUrl, "/api/mobile/model", token)
            .post(payload.toRequestBody(jsonMedia))
            .build()
        shortClient.newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw IOException("Model switch failed (HTTP ${res.code})")
        }
    }

    fun parseSseEvent(type: String?, data: String): ChatStreamEvent? {
        return try {
            when (type) {
                "route" -> {
                    val ev = json.decodeFromString(SseRouteEvent.serializer(), data)
                    ChatStreamEvent.Route(ev.personaId, ev.personaName, ev.reason)
                }
                "token" -> {
                    val ev = json.decodeFromString(SseTokenEvent.serializer(), data)
                    ChatStreamEvent.Token(ev.text)
                }
                "sources" -> {
                    val ev = json.decodeFromString(SseSourcesEvent.serializer(), data)
                    ChatStreamEvent.Sources(ev.sources, ev.libraryMissing)
                }
                "done" -> {
                    val ev = json.decodeFromString(SseDoneEvent.serializer(), data)
                    ChatStreamEvent.Done(ev.conversation, ev.reply)
                }
                "error" -> {
                    val ev = json.decodeFromString(SseErrorEvent.serializer(), data)
                    ChatStreamEvent.Error(ev.message)
                }
                else -> null
            }
        } catch (e: Exception) {
            ChatStreamEvent.Error("Parse error: ${e.message}")
        }
    }

    fun streamChat(
        baseUrl: String,
        token: String,
        requestPayload: MobileChatRequest,
        onEvent: (ChatStreamEvent) -> Unit,
        onClosed: () -> Unit,
    ): EventSource {
        val bodyStr = json.encodeToString(MobileChatRequest.serializer(), requestPayload)
        val req = buildRequest(baseUrl, "/api/mobile/chat", token)
            .header("Accept", "text/event-stream")
            .post(bodyStr.toRequestBody(jsonMedia))
            .build()

        var finished = false
        val listener = object : EventSourceListener() {
            override fun onEvent(
                eventSource: EventSource,
                id: String?,
                type: String?,
                data: String,
            ) {
                val parsed = parseSseEvent(type, data) ?: return
                if (parsed is ChatStreamEvent.Done || parsed is ChatStreamEvent.Error) {
                    finished = true
                }
                onEvent(parsed)
            }

            override fun onClosed(eventSource: EventSource) {
                onClosed()
            }

            override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
                if (!finished) {
                    val msg = when {
                        response?.code == 401 -> "Unauthorized — check your Access Token in Settings."
                        response != null -> "Laptop server returned HTTP ${response.code}"
                        t?.message?.contains("cancel", ignoreCase = true) == true -> null
                        else -> "Could not reach your home laptop (${t?.message ?: "network error"})."
                    }
                    if (msg != null) {
                        onEvent(ChatStreamEvent.Error(msg))
                    }
                }
                onClosed()
            }
        }

        return EventSources.createFactory(streamClient).newEventSource(req, listener)
    }
}
