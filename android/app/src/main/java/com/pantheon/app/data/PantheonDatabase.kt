package com.pantheon.app.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase

@Entity(tableName = "conversations")
data class ConversationEntity(
    @PrimaryKey val id: String,
    val title: String,
    val updatedAt: Long,
    val payloadJson: String,
)

@Entity(tableName = "kv_cache")
data class KvCacheEntity(
    @PrimaryKey val key: String,
    val json: String,
    val updatedAt: Long,
)

@Dao
interface PantheonDao {
    @Query("SELECT * FROM conversations ORDER BY updatedAt DESC")
    suspend fun listConversations(): List<ConversationEntity>

    @Query("SELECT * FROM conversations WHERE id = :id LIMIT 1")
    suspend fun getConversation(id: String): ConversationEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertConversation(entity: ConversationEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertConversations(entities: List<ConversationEntity>)

    @Query("DELETE FROM conversations WHERE id = :id")
    suspend fun deleteConversation(id: String)

    @Query("DELETE FROM conversations")
    suspend fun clearConversations()

    @Query("SELECT json FROM kv_cache WHERE `key` = :key LIMIT 1")
    suspend fun getCache(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putCache(entry: KvCacheEntity)
}

@Database(
    entities = [ConversationEntity::class, KvCacheEntity::class],
    version = 1,
    exportSchema = false,
)
abstract class PantheonDatabase : RoomDatabase() {
    abstract fun dao(): PantheonDao

    companion object {
        @Volatile
        private var INSTANCE: PantheonDatabase? = null

        fun get(context: Context): PantheonDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    PantheonDatabase::class.java,
                    "pantheon_mobile.db",
                ).fallbackToDestructiveMigration().build().also { INSTANCE = it }
            }
        }
    }
}
