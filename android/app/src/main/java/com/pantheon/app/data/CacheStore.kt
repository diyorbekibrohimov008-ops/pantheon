package com.pantheon.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import kotlin.random.Random

class CacheStore(
    private val dao: PantheonDao,
    val api: PantheonApi,
) {
    private val codec = api.json

    suspend fun loadBootstrap(): BootstrapResponse? = withContext(Dispatchers.IO) {
        val raw = dao.getCache("bootstrap") ?: return@withContext null
        runCatching { codec.decodeFromString(BootstrapResponse.serializer(), raw) }.getOrNull()
    }

    suspend fun saveBootstrap(resp: BootstrapResponse) = withContext(Dispatchers.IO) {
        val text = codec.encodeToString(BootstrapResponse.serializer(), resp)
        dao.putCache(KvCacheEntity("bootstrap", text, System.currentTimeMillis()))
    }

    suspend fun loadQuotes(): List<PersonaQuoteDto> = withContext(Dispatchers.IO) {
        val raw = dao.getCache("quotes") ?: return@withContext emptyList()
        runCatching {
            codec.decodeFromString(ListSerializer(PersonaQuoteDto.serializer()), raw)
        }.getOrDefault(emptyList())
    }

    suspend fun saveQuotes(items: List<PersonaQuoteDto>) = withContext(Dispatchers.IO) {
        if (items.isNotEmpty()) {
            val text = codec.encodeToString(ListSerializer(PersonaQuoteDto.serializer()), items)
            dao.putCache(KvCacheEntity("quotes", text, System.currentTimeMillis()))
        }
    }

    suspend fun loadArchiveSummary(): ArchiveListResponse? = withContext(Dispatchers.IO) {
        val raw = dao.getCache("archive_summary") ?: return@withContext null
        runCatching { codec.decodeFromString(ArchiveListResponse.serializer(), raw) }.getOrNull()
    }

    fun pickRandomQuote(pool: List<PersonaQuoteDto>, rng: Random = Random.Default): PersonaQuoteDto {
        return if (pool.isEmpty()) INITIAL_PLACEHOLDER_QUOTE else pool[rng.nextInt(pool.size)]
    }

    suspend fun loadChats(): List<ConversationDto> = withContext(Dispatchers.IO) {
        dao.listConversations().mapNotNull { row ->
            runCatching { codec.decodeFromString(ConversationDto.serializer(), row.payloadJson) }.getOrNull()
        }
    }

    suspend fun loadChat(id: String): ConversationDto? = withContext(Dispatchers.IO) {
        val row = dao.getConversation(id) ?: return@withContext null
        runCatching { codec.decodeFromString(ConversationDto.serializer(), row.payloadJson) }.getOrNull()
    }

    suspend fun upsertChat(chat: ConversationDto) = withContext(Dispatchers.IO) {
        val encoded = codec.encodeToString(ConversationDto.serializer(), chat)
        dao.upsertConversation(ConversationEntity(chat.id, chat.title, chat.updatedAt, encoded))
    }

    suspend fun deleteChat(id: String) = withContext(Dispatchers.IO) {
        dao.deleteConversation(id)
    }

    suspend fun refreshFromLaptop(
        baseUrl: String,
        token: String,
    ): Pair<List<ConversationDto>, ArchiveListResponse> = withContext(Dispatchers.IO) {
        val summary = api.listArchive(baseUrl, token)
        dao.putCache(
            KvCacheEntity(
                "archive_summary",
                codec.encodeToString(ArchiveListResponse.serializer(), summary),
                System.currentTimeMillis(),
            ),
        )

        val localMap = loadChats().associateBy { it.id }
        val activeIds = HashSet<String>()

        for (item in summary.items) {
            if (item.deletedFromApp) {
                dao.deleteConversation(item.id)
                continue
            }
            activeIds.add(item.id)
            val existing = localMap[item.id]
            val stale = existing == null ||
                item.updatedAt > existing.updatedAt ||
                item.turnCount != existing.turns.size ||
                item.title != existing.title

            if (stale) {
                val remoteChat = runCatching {
                    api.getArchivedConversation(baseUrl, token, item.id)
                }.getOrNull()
                if (remoteChat != null) {
                    upsertChat(remoteChat)
                } else if (existing == null) {
                    upsertChat(
                        ConversationDto(
                            id = item.id,
                            title = item.title,
                            mode = item.mode,
                            fixedPersonaId = item.fixedPersonaId,
                            turns = emptyList(),
                            updatedAt = item.updatedAt,
                        ),
                    )
                }
            }
        }

        localMap.keys.forEach { id ->
            if (id !in activeIds) dao.deleteConversation(id)
        }
        loadChats() to summary
    }
}
