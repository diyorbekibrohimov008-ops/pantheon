package com.pantheon.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pantheon.app.data.PersonaSummaryDto
import com.pantheon.app.theme.JakartaFont
import com.pantheon.app.theme.LocalPantheonColors
import com.pantheon.app.theme.NewsreaderFont
import com.pantheon.app.ui.PantheonUiState
import com.pantheon.app.ui.components.PantheonLogo

@Composable
fun LibraryScreen(
    state: PantheonUiState,
    onOpenDrawer: () -> Unit,
    onOpenSettings: () -> Unit,
    onSelectPersona: (PersonaSummaryDto) -> Unit,
) {
    val colors = LocalPantheonColors.current
    var query by remember { mutableStateOf("") }
    var activeField by remember { mutableStateOf("all") }
    var showByo by remember { mutableStateOf(false) }

    val hiddenByoCount = remember(state.personas) {
        state.personas.count { it.byo && !it.hasLibrary }
    }

    val visibleFields = remember(state.fields, activeField) {
        if (activeField == "all") state.fields else state.fields.filter { it.id == activeField }
    }

    val filteredByField = remember(state.personas, state.fields, query, showByo) {
        val q = query.trim().lowercase()
        val pool = state.personas.filter { p ->
            val okByo = showByo || !p.byo || p.hasLibrary
            val okQuery = q.isEmpty() ||
                "${p.name} ${p.shortName} ${p.essence} ${p.libraryNote}".lowercase().contains(q)
            okByo && okQuery
        }
        state.fields.associate { f ->
            f.id to pool.filter { f.id in it.fields }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvas)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        // Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable { onOpenDrawer() }
                    .padding(2.dp),
            ) {
                PantheonLogo(size = 28.dp)
            }
            Spacer(Modifier.width(10.dp))
            Text(
                text = "Library",
                fontFamily = NewsreaderFont,
                fontSize = 24.sp,
                color = colors.ink,
                modifier = Modifier.weight(1f),
            )
            if (hiddenByoCount > 0) {
                Text(
                    text = if (showByo) "BYO on ($hiddenByoCount)" else "Show BYO ($hiddenByoCount)",
                    fontFamily = JakartaFont,
                    fontSize = 11.5.sp,
                    color = if (showByo) colors.ink else colors.muted,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(if (showByo) colors.slateInk.copy(alpha = 0.2f) else colors.surface)
                        .border(
                            1.dp,
                            if (showByo) colors.slateInk else colors.rule,
                            RoundedCornerShape(999.dp),
                        )
                        .clickable { showByo = !showByo }
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                )
            }
        }

        // Search input
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Search thinkers or works…", fontSize = 13.sp, color = colors.muted) },
            singleLine = true,
            shape = RoundedCornerShape(999.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = colors.brass,
                unfocusedBorderColor = colors.rule,
                focusedContainerColor = colors.elevated,
                unfocusedContainerColor = colors.elevated,
                focusedTextColor = colors.ink,
                unfocusedTextColor = colors.ink,
            ),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp),
        )

        Spacer(Modifier.height(10.dp))

        // Horizontal discipline filter pills
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            DisciplinePill(
                label = "All disciplines (${state.fields.size})",
                selected = activeField == "all",
                onClick = { activeField = "all" },
            )
            state.fields.forEach { f ->
                DisciplinePill(
                    label = f.label,
                    selected = activeField == f.id,
                    onClick = { activeField = f.id },
                )
            }
        }

        Spacer(Modifier.height(10.dp))
        HorizontalDivider(color = colors.rule.copy(alpha = 0.8f))

        if (state.personas.isEmpty()) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    text = "Connect your home laptop in Settings to load all 114 thinkers and 11 disciplines.",
                    fontFamily = JakartaFont,
                    fontSize = 13.5.sp,
                    color = colors.muted,
                )
                Spacer(Modifier.height(12.dp))
                Text(
                    text = "Open Settings",
                    fontFamily = JakartaFont,
                    fontWeight = FontWeight.Medium,
                    fontSize = 13.sp,
                    color = colors.brassFg,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(colors.brass)
                        .clickable { onOpenSettings() }
                        .padding(horizontal = 16.dp, vertical = 9.dp),
                )
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.weight(1f),
            ) {
                visibleFields.forEach { field ->
                    val list = filteredByField[field.id].orEmpty()
                    if (list.isNotEmpty()) {
                        item(key = "hdr_${field.id}") {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 10.dp, bottom = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.Bottom,
                            ) {
                                Text(
                                    text = field.label,
                                    fontFamily = NewsreaderFont,
                                    fontSize = 21.sp,
                                    color = colors.ink,
                                )
                                Text(
                                    text = "${list.size} minds",
                                    fontFamily = JakartaFont,
                                    fontSize = 11.5.sp,
                                    color = colors.muted,
                                )
                            }
                            HorizontalDivider(color = colors.rule.copy(alpha = 0.7f))
                        }

                        items(list, key = { "${field.id}_${it.id}" }) { persona ->
                            PersonaRowCard(
                                persona = persona,
                                onClick = { onSelectPersona(persona) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DisciplinePill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val colors = LocalPantheonColors.current
    Text(
        text = label,
        fontFamily = JakartaFont,
        fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal,
        fontSize = 12.sp,
        color = if (selected) colors.ink else colors.muted,
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .background(if (selected) colors.brass.copy(alpha = 0.16f) else colors.surface)
            .border(
                1.dp,
                if (selected) colors.brass else colors.rule,
                RoundedCornerShape(999.dp),
            )
            .clickable { onClick() }
            .padding(horizontal = 12.dp, vertical = 7.dp),
    )
}

@Composable
private fun PersonaRowCard(
    persona: PersonaSummaryDto,
    onClick: () -> Unit,
) {
    val colors = LocalPantheonColors.current
    val initials = remember(persona.shortName) {
        val parts = persona.shortName.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        when {
            parts.size >= 2 -> "${parts.first().first()}${parts.last().first()}".uppercase()
            parts.isNotEmpty() -> parts.first().take(2).uppercase()
            else -> "PA"
        }
    }
    val years = buildString {
        if (persona.born != 0) {
            append(if (persona.born < 0) "${-persona.born} BC" else "${persona.born}")
            append("–")
            append(
                when {
                    persona.died == null -> "present"
                    persona.died < 0 -> "${-persona.died} BC"
                    else -> "${persona.died}"
                },
            )
        }
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(colors.surface.copy(alpha = 0.7f))
            .border(1.dp, colors.rule.copy(alpha = 0.7f), RoundedCornerShape(14.dp))
            .clickable { onClick() }
            .padding(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(38.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(colors.elevated)
                .border(1.dp, colors.rule, RoundedCornerShape(8.dp)),
        ) {
            Text(
                text = initials,
                fontFamily = NewsreaderFont,
                fontSize = 14.sp,
                color = colors.brass,
            )
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = persona.name,
                    fontFamily = NewsreaderFont,
                    fontWeight = FontWeight.Medium,
                    fontSize = 16.5.sp,
                    color = colors.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (years.isNotBlank()) {
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = years,
                        fontFamily = JakartaFont,
                        fontSize = 11.sp,
                        color = colors.muted,
                    )
                }
            }
            Spacer(Modifier.height(3.dp))
            Text(
                text = persona.essence,
                fontFamily = JakartaFont,
                fontSize = 12.5.sp,
                lineHeight = 18.sp,
                color = colors.muted,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (persona.libraryNote.isNotBlank()) {
                Spacer(Modifier.height(4.dp))
                Text(
                    text = persona.libraryNote,
                    fontFamily = JakartaFont,
                    fontSize = 11.sp,
                    color = colors.muted.copy(alpha = 0.75f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
