package com.pantheon.app

import com.pantheon.app.data.ChatStreamEvent
import com.pantheon.app.data.FileParser
import com.pantheon.app.data.PantheonApi
import com.pantheon.app.data.PersonaQuoteDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.util.zip.Deflater

class PantheonCoreTest {

    @Test
    fun parsePlainTextAndTruncateLongFiles() {
        val small = FileParser.parseBytes("notes.txt", "Stoic reflections on time.".toByteArray())
        assertEquals("notes.txt", small.name)
        assertEquals("Stoic reflections on time.", small.text)
        assertEquals(null, small.truncated)

        val hugeText = "a".repeat(30_000)
        val large = FileParser.parseBytes("big.md", hugeText.toByteArray())
        assertEquals(FileParser.MAX_ATTACHMENT_CHARS, large.text.length)
        assertEquals(true, large.truncated)
    }

    @Test
    fun parseCompressedPdfStreamText() {
        val streamBody = "BT (Strategy depends on clarity) Tj ET".toByteArray(Charsets.ISO_8859_1)
        val deflater = Deflater()
        deflater.setInput(streamBody)
        deflater.finish()
        val deflated = ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (!deflater.finished()) {
            val n = deflater.inflateOrDeflate(buf)
            if (n > 0) deflated.write(buf, 0, n)
        }
        deflater.end()

        val pdfBytes = ByteArrayOutputStream().apply {
            write("%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n".toByteArray(Charsets.ISO_8859_1))
            write(deflated.toByteArray())
            write("\nendstream\nendobj\n".toByteArray(Charsets.ISO_8859_1))
        }.toByteArray()

        val parsed = FileParser.parseBytes("brief.pdf", pdfBytes)
        assertTrue(parsed.text.contains("Strategy depends on clarity"))
    }

    private fun Deflater.inflateOrDeflate(buf: ByteArray): Int = deflate(buf)

    @Test
    fun parseSseEventsFromMobileBackend() {
        val api = PantheonApi()
        val route = api.parseSseEvent(
            "route",
            """{"personaId":"machiavelli","personaName":"Niccolò Machiavelli","reason":"Named directly"}""",
        ) as ChatStreamEvent.Route
        assertEquals("machiavelli", route.personaId)
        assertEquals("Named directly", route.reason)

        val tok = api.parseSseEvent("token", """{"text":"Own arms"}""") as ChatStreamEvent.Token
        assertEquals("Own arms", tok.text)

        val sources = api.parseSseEvent(
            "sources",
            """{"sources":[{"text":"Excerpt","work":"The Prince","section":"Ch XIII","score":0.9}],"libraryMissing":false}""",
        ) as ChatStreamEvent.Sources
        assertEquals(1, sources.sources.size)
        assertEquals("The Prince", sources.sources[0].work)
    }

    @Test
    fun formatFileSizeReadable() {
        assertEquals("512 B", FileParser.formatFileSize(512))
        assertEquals("2.0 KB", FileParser.formatFileSize(2048))
    }

    @Test
    fun randomQuoteSelectionCoversPool() {
        val pool = listOf(
            PersonaQuoteDto("a", "Author A", "Line one"),
            PersonaQuoteDto("b", "Author B", "Line two"),
            PersonaQuoteDto("c", "Author C", "Line three"),
        )
        val picked = pool[kotlin.random.Random(42).nextInt(pool.size)]
        assertTrue(pool.contains(picked))
    }
}
