package com.pantheon.app.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.pantheonDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "pantheon_prefs",
)

data class AppPrefs(
    val serverUrl: String = "",
    val accessToken: String = "",
    val darkTheme: Boolean = true,
    val backend: String = "direct",
    val modelId: String = "qwen3:8b",
    val thinkFirst: Boolean = false,
)

class PrefsStore(private val context: Context) {
    private object Keys {
        val SERVER_URL = stringPreferencesKey("server_url")
        val ACCESS_TOKEN = stringPreferencesKey("access_token")
        val DARK_THEME = booleanPreferencesKey("dark_theme")
        val BACKEND = stringPreferencesKey("backend")
        val MODEL_ID = stringPreferencesKey("model_id")
        val THINK_FIRST = booleanPreferencesKey("think_first")
    }

    val prefsFlow: Flow<AppPrefs> = context.pantheonDataStore.data.map { p ->
        AppPrefs(
            serverUrl = p[Keys.SERVER_URL] ?: "",
            accessToken = p[Keys.ACCESS_TOKEN] ?: "",
            darkTheme = p[Keys.DARK_THEME] ?: true,
            backend = p[Keys.BACKEND] ?: "direct",
            modelId = p[Keys.MODEL_ID] ?: "qwen3:8b",
            thinkFirst = p[Keys.THINK_FIRST] ?: false,
        )
    }

    suspend fun updateServer(url: String, token: String) {
        val cleaned = url.trim().trimEnd('/')
        context.pantheonDataStore.edit { p ->
            p[Keys.SERVER_URL] = cleaned
            p[Keys.ACCESS_TOKEN] = token.trim()
        }
    }

    suspend fun setDarkTheme(dark: Boolean) {
        context.pantheonDataStore.edit { p ->
            p[Keys.DARK_THEME] = dark
        }
    }

    suspend fun updateModel(backend: String, modelId: String) {
        context.pantheonDataStore.edit { p ->
            p[Keys.BACKEND] = backend
            p[Keys.MODEL_ID] = modelId
        }
    }

    suspend fun setThinkFirst(enabled: Boolean) {
        context.pantheonDataStore.edit { p ->
            p[Keys.THINK_FIRST] = enabled
        }
    }
}
