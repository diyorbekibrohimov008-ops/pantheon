package com.pantheon.app.data

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import java.io.ByteArrayOutputStream
import java.util.UUID
import java.util.zip.Inflater

/**
 * 100% on-device local file attachment parser supporting text/code/CSV/JSON/MD
 * and PDF text extraction (both uncompressed and FlateDecode streams), matching
 * desktop's 15 MB size limit and 24,000-character context window cap.
 */
object FileParser {
    const val MAX_FILE_BYTES = 15L * 1024L * 1024L
    const val MAX_ATTACHMENT_CHARS = 24_000

    fun formatFileSize(bytes: Long): String {
        if (bytes < 1024) return "$bytes B"
        if (bytes < 1024 * 1024) return String.format("%.1f KB", bytes / 1024.0)
        return String.format("%.1f MB", bytes / (1024.0 * 1024.0))
    }

    fun parseUri(resolver: ContentResolver, uri: Uri): AttachmentDto {
        var name = "attachment.txt"
        var size = 0L

        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIdx >= 0) name = cursor.getString(nameIdx) ?: name
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) size = cursor.getLong(sizeIdx)
                }
            }

        if (size > MAX_FILE_BYTES) {
            throw IllegalArgumentException("$name is larger than 15 MB and was skipped.")
        }

        val bytes = resolver.openInputStream(uri)?.use { input ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            var total = 0L
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                total += n
                if (total > MAX_FILE_BYTES) {
                    throw IllegalArgumentException("$name is larger than 15 MB and was skipped.")
                }
                out.write(buf, 0, n)
            }
            out.toByteArray()
        } ?: ByteArray(0)

        return parseBytes(name = name, bytes = bytes)
    }

    fun parseBytes(name: String, bytes: ByteArray): AttachmentDto {
        val id = UUID.randomUUID().toString()
        val isPdf = name.lowercase().endsWith(".pdf") ||
            (bytes.size >= 4 && bytes[0] == '%'.code.toByte() && bytes[1] == 'P'.code.toByte() &&
                bytes[2] == 'D'.code.toByte() && bytes[3] == 'F'.code.toByte())

        val extracted = if (isPdf) {
            extractPdfText(bytes)
        } else {
            bytes.toString(Charsets.UTF_8)
                .replace("\u0000", "")
                .replace("\r\n", "\n")
                .trim()
        }

        val note = if (isPdf && extracted.isEmpty()) {
            "Scanned/image PDF — no embedded text found"
        } else null

        val truncated = extracted.length > MAX_ATTACHMENT_CHARS
        val finalText = if (truncated) extracted.take(MAX_ATTACHMENT_CHARS) else extracted

        return AttachmentDto(
            id = id,
            name = name,
            size = bytes.size.toLong(),
            text = finalText,
            truncated = if (truncated) true else null,
            note = note,
        )
    }

    private fun decodePdfLiteral(raw: String): String {
        val sb = StringBuilder()
        var i = 0
        while (i < raw.length) {
            val c = raw[i]
            if (c == '\\' && i + 1 < raw.length) {
                when (val next = raw[i + 1]) {
                    'n' -> { sb.append('\n'); i += 2 }
                    'r' -> { sb.append('\r'); i += 2 }
                    't' -> { sb.append('\t'); i += 2 }
                    '(', ')', '\\' -> { sb.append(next); i += 2 }
                    in '0'..'7' -> {
                        var oct = ""
                        var j = i + 1
                        while (j < raw.length && oct.length < 3 && raw[j] in '0'..'7') {
                            oct += raw[j]; j++
                        }
                        sb.append(oct.toInt(8).toChar())
                        i = j
                    }
                    else -> { sb.append(next); i += 2 }
                }
            } else {
                sb.append(c)
                i++
            }
        }
        return sb.toString()
    }

    private fun extractOperators(content: String): String {
        val chunks = mutableListOf<String>()
        val tjRegex = Regex("""\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj""")
        for (m in tjRegex.findAll(content)) {
            val s = decodePdfLiteral(m.groupValues[1]).trim()
            if (s.isNotEmpty()) chunks.add(s)
        }
        val tjArrayRegex = Regex("""\[([\s\S]*?)\]\s*TJ""")
        val innerRegex = Regex("""\(([^()\\]*(?:\\.[^()\\]*)*)\)""")
        for (m in tjArrayRegex.findAll(content)) {
            val parts = innerRegex.findAll(m.groupValues[1]).map { decodePdfLiteral(it.groupValues[1]) }.joinToString("")
            if (parts.trim().isNotEmpty()) chunks.add(parts.trim())
        }
        return chunks.joinToString(" ")
            .replace(Regex("""[ \t]{2,}"""), " ")
            .trim()
    }

    private fun tryInflate(data: ByteArray): ByteArray? {
        return try {
            val inflater = Inflater()
            inflater.setInput(data)
            val out = ByteArrayOutputStream()
            val buf = ByteArray(8192)
            while (!inflater.finished()) {
                val n = inflater.inflate(buf)
                if (n <= 0) break
                out.write(buf, 0, n)
                if (out.size() > 2 * 1024 * 1024) break
            }
            inflater.end()
            out.toByteArray()
        } catch (_: Exception) {
            null
        }
    }

    fun extractPdfText(bytes: ByteArray): String {
        val latin = String(bytes, Charsets.ISO_8859_1)
        val collected = mutableListOf<String>()
        val direct = extractOperators(latin)
        if (direct.isNotEmpty()) collected.add(direct)

        val streamStart = "stream"
        val streamEnd = "endstream"
        var pos = 0
        while (pos < latin.length) {
            val sIdx = latin.indexOf(streamStart, pos)
            if (sIdx < 0) break
            var bodyStart = sIdx + streamStart.length
            if (bodyStart < latin.length && latin[bodyStart] == '\r') bodyStart++
            if (bodyStart < latin.length && latin[bodyStart] == '\n') bodyStart++
            val eIdx = latin.indexOf(streamEnd, bodyStart)
            if (eIdx < 0) break

            val rawSlice = bytes.copyOfRange(bodyStart, eIdx)
            val inflated = tryInflate(rawSlice)
            if (inflated != null && inflated.isNotEmpty()) {
                val txt = extractOperators(String(inflated, Charsets.ISO_8859_1))
                if (txt.isNotEmpty()) collected.add(txt)
            }
            pos = eIdx + streamEnd.length
            if (collected.sumOf { it.length } > MAX_ATTACHMENT_CHARS + 2000) break
        }
        return collected.joinToString("\n\n").trim()
    }
}
