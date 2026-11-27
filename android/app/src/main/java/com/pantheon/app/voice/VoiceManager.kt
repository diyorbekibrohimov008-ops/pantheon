package com.pantheon.app.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.Locale

enum class VoiceStatus {
    Idle,
    Listening,
    Speaking,
}

class VoiceManager(private val context: Context) {
    private val _status = MutableStateFlow(VoiceStatus.Idle)
    val status: StateFlow<VoiceStatus> = _status

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var recognizer: SpeechRecognizer? = null

    init {
        tts = TextToSpeech(context.applicationContext) { code ->
            if (code == TextToSpeech.SUCCESS) {
                tts?.language = Locale.US
                ttsReady = true
            }
        }
    }

    fun startListening(onResult: (String) -> Unit) {
        stopSpeaking()
        _error.value = null

        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            _error.value = "Speech recognition is not available on this device."
            return
        }

        try {
            recognizer?.destroy()
            val sr = SpeechRecognizer.createSpeechRecognizer(context)
            recognizer = sr
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    _status.value = VoiceStatus.Listening
                }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {
                    if (_status.value == VoiceStatus.Listening) {
                        _status.value = VoiceStatus.Idle
                    }
                }
                override fun onError(errorCode: Int) {
                    _status.value = VoiceStatus.Idle
                    if (errorCode != SpeechRecognizer.ERROR_NO_MATCH &&
                        errorCode != SpeechRecognizer.ERROR_CLIENT
                    ) {
                        _error.value = "Voice input stopped (code $errorCode)"
                    }
                }
                override fun onResults(results: Bundle?) {
                    _status.value = VoiceStatus.Idle
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val spoken = matches?.firstOrNull()?.trim()
                    if (!spoken.isNullOrEmpty()) {
                        onResult(spoken)
                    }
                }
                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.US.toLanguageTag())
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            }
            sr.startListening(intent)
        } catch (e: Exception) {
            _status.value = VoiceStatus.Idle
            _error.value = e.message ?: "Could not start voice recognition"
        }
    }

    fun stopListening() {
        runCatching { recognizer?.stopListening() }
        runCatching { recognizer?.cancel() }
        if (_status.value == VoiceStatus.Listening) {
            _status.value = VoiceStatus.Idle
        }
    }

    fun speak(text: String) {
        if (!ttsReady || text.isBlank()) return
        val cleaned = text
            .replace(Regex("""[*_`#>\[\]]"""), " ")
            .replace(Regex("""\s+"""), " ")
            .trim()
        if (cleaned.isEmpty()) return
        _status.value = VoiceStatus.Speaking
        tts?.speak(cleaned.take(3600), TextToSpeech.QUEUE_FLUSH, null, "pantheon_reply")
    }

    fun stopSpeaking() {
        runCatching { tts?.stop() }
        if (_status.value == VoiceStatus.Speaking) {
            _status.value = VoiceStatus.Idle
        }
    }

    fun release() {
        runCatching { recognizer?.destroy() }
        runCatching { tts?.stop(); tts?.shutdown() }
    }
}
