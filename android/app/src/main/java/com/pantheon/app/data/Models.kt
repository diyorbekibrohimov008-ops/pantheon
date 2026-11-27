package com.pantheon.app.data

import kotlinx.serialization.Serializable

@Serializable
data class PassageDto(
    val text: String = "",
    val work: String = "",
    val section: String = "",
    val score: Double = 0.0,
)

@Serializable
data class AttachmentDto(
    val id: String,
    val name: String,
    val size: Long,
    val text: String = "",
    val truncated: Boolean? = null,
    val note: String? = null,
)

@Serializable
data class StoredTurnDto(
    val role: String,
    val personaId: String? = null,
    val content: String = "",
    val sources: List<PassageDto>? = null,
    val routeReason: String? = null,
    val reasoning: String? = null,
    val libraryMissing: Boolean? = null,
    val attachments: List<AttachmentDto>? = null,
)

@Serializable
data class ConversationDto(
    val id: String,
    val title: String,
    val titleCustomized: Boolean? = null,
    val mode: String = "auto",
    val fixedPersonaId: String? = null,
    val turns: List<StoredTurnDto> = emptyList(),
    val updatedAt: Long = System.currentTimeMillis(),
    val deletedFromApp: Boolean? = null,
    val deletedAt: String? = null,
)

@Serializable
data class FieldDefDto(
    val id: String,
    val label: String,
    val description: String = "",
)

@Serializable
data class PersonaSummaryDto(
    val id: String,
    val name: String,
    val shortName: String,
    val born: Int = 0,
    val died: Int? = null,
    val fields: List<String> = emptyList(),
    val essence: String = "",
    val libraryNote: String = "",
    val byo: Boolean = false,
    val hasLibrary: Boolean = false,
)

@Serializable
data class ModelPresetDto(
    val id: String,
    val shortLabel: String,
    val label: String,
    val sizeGb: Double = 0.0,
)

@Serializable
data class OllamaStatusDto(
    val reachable: Boolean = false,
    val loadedModels: List<String> = emptyList(),
    val installedModels: List<String> = emptyList(),
)

@Serializable
data class BootstrapResponse(
    val ok: Boolean = false,
    val version: String = "",
    val archiveDir: String = "",
    val ollama: OllamaStatusDto = OllamaStatusDto(),
    val defaultModel: String = "qwen3:8b",
    val models: List<ModelPresetDto> = emptyList(),
    val fields: List<FieldDefDto> = emptyList(),
    val personas: List<PersonaSummaryDto> = emptyList(),
)

@Serializable
data class PersonaQuoteDto(
    val personaId: String,
    val author: String,
    val text: String,
)

@Serializable
data class ArchiveSummaryDto(
    val id: String,
    val title: String,
    val mode: String = "auto",
    val fixedPersonaId: String? = null,
    val turnCount: Int = 0,
    val updatedAt: Long = 0L,
    val archivedAt: String = "",
    val deletedFromApp: Boolean = false,
    val deletedAt: String? = null,
)

@Serializable
data class ArchiveListResponse(
    val archiveDir: String = "",
    val items: List<ArchiveSummaryDto> = emptyList(),
)

@Serializable
data class ArchiveActionRequest(
    val action: String,
    val id: String? = null,
    val conversation: ConversationDto? = null,
)

@Serializable
data class ArchiveRestoreResponse(
    val ok: Boolean = false,
    val conversation: ConversationDto? = null,
)

@Serializable
data class MobileChatRequest(
    val conversationId: String,
    val mode: String,
    val fixedPersonaId: String? = null,
    val overridePersonaId: String? = null,
    val title: String? = null,
    val titleCustomized: Boolean = false,
    val turns: List<StoredTurnDto>,
    val message: String,
    val attachments: List<AttachmentDto>? = null,
    val backend: String = "direct",
    val model: String = "qwen3:8b",
    val thinkFirst: Boolean = false,
    val voice: Boolean = false,
)

@Serializable
data class ModelSwitchRequest(
    val model: String,
    val prewarm: Boolean = false,
)

@Serializable
data class SseRouteEvent(
    val personaId: String,
    val personaName: String = "",
    val reason: String = "",
)

@Serializable
data class SseTokenEvent(
    val text: String = "",
)

@Serializable
data class SseSourcesEvent(
    val sources: List<PassageDto> = emptyList(),
    val libraryMissing: Boolean = false,
)

@Serializable
data class SseDoneEvent(
    val conversation: ConversationDto,
    val reply: StoredTurnDto,
)

@Serializable
data class SseErrorEvent(
    val message: String = "Stream error",
)

val DEFAULT_MODEL_PRESETS = listOf(
    ModelPresetDto(
        id = "qwen3:8b",
        shortLabel = "Qwen 3 8B",
        label = "Qwen 3 8B (Default · ~5.2 GB · strong reasoning)",
        sizeGb = 5.2,
    ),
    ModelPresetDto(
        id = "gemma3:4b",
        shortLabel = "Gemma 3 4B",
        label = "Gemma 3 4B (~3.3 GB · fast & lightweight)",
        sizeGb = 3.3,
    ),
    ModelPresetDto(
        id = "llama3.1:8b",
        shortLabel = "Llama 3.1 8B",
        label = "Llama 3.1 8B (~4.9 GB · general purpose)",
        sizeGb = 4.9,
    ),
)

val INITIAL_PLACEHOLDER_QUOTE = PersonaQuoteDto(
    personaId = "",
    author = "Pantheon",
    text = "Connect your local server in Settings to unlock all 130 minds and primary-source libraries.",
)
