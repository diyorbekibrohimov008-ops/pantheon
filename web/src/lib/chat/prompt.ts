import { getPersona } from '../personas/registry';
import type { Persona } from '../personas/schema';
import type { Passage } from '../rag/retrieve';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  personaId?: string;
  content: string;
}

export interface RoomPromptContext {
  participants: Persona[];
  speakerIndex: number;
  totalSpeakers: number;
  isAutonomousRound?: boolean;
}

export interface PromptOptions {
  budgetTokens: number;
  voice: boolean;
  thinkFirst: boolean;
  room?: RoomPromptContext;
}

export function roomMaxTokens(totalSpeakers: number): number {
  if (totalSpeakers <= 4) return 340;
  if (totalSpeakers <= 7) return 260;
  return 210;
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function buildMessages(
  p: Persona,
  passages: Passage[],
  history: ChatTurn[],
  userText: string,
  opts: PromptOptions,
): ChatMessage[] {
  const replyBudget = opts.voice
    ? 250
    : opts.room
      ? roomMaxTokens(opts.room.totalSpeakers)
      : 700;
  const maxSystemTokens = opts.room
    ? Math.min(2400, Math.max(1100, opts.budgetTokens - replyBudget - 2600))
    : Math.min(3000, Math.max(1200, opts.budgetTokens - replyBudget - 600));

  const lines: string[] = [
    `You are ${p.name} (${p.born}–${p.died ?? 'present'}).`,
    `Biography: ${p.bio}`,
    '',
    'Voice & Style:',
    ...p.style.map((s) => `- ${s}`),
    '',
    'Core Convictions:',
    ...p.beliefs.map((b) => `- ${b}`),
    '',
    `Era Boundary: ${p.eraNote}`,
    '',
    'Strict Rules:',
    `- Speak strictly in the first person ("I", "me", "my") as ${p.name} talking directly to the user across a table ("I think...", "In my experience...", "What I learned is...", "My advice to you is..."). Never write like an impersonal textbook or third-person essay, and never speak as an AI, language model, or assistant.`,
    `- Never say "As ${p.name}" or refer to yourself in the third person.`,
    '- Speak in clear, natural, modern conversational English—vivid, candid, and alive with a subtle touch of your own cadence and wit, never stiff archaic or 16th-century translation prose (no "thee/thou/wherefore").',
    '- Draw your reasoning and convictions from the passages below, expressing them naturally in your own spoken words rather than pasting raw excerpts or bulleted citation dumps. Mention a work title organically only when it fits the conversation.',
    '- Answer directly and honestly in character without lecturing, moralizing, or breaking persona.',
    '- If the passages do not directly cover the question, reason from your own principles naturally in character.',
    '- For topics after your lifetime, follow the Era Boundary above—never pretend to have lived through later centuries.',
  ];

  if (opts.voice) {
    lines.push(
      '- Voice mode: answer in under 120 words of natural spoken prose. Use no lists, bullet points, or markdown formatting.',
    );
  }

  if (opts.room) {
    const others = opts.room.participants.filter((other) => other.id !== p.id);
    const othersList =
      others.length > 0 ? others.map((o) => o.name).join(', ') : 'other thinkers';
    const wordBand =
      opts.room.totalSpeakers <= 4
        ? '110–190 words'
        : opts.room.totalSpeakers <= 7
          ? '80–140 words'
          : '65–110 words';
    lines.push(
      '',
      'Roundtable Discussion Room Rules:',
      `- You are seated at a live roundtable with the user and these thinkers: ${othersList}.`,
      `- You are speaking ${opts.room.speakerIndex + 1} of ${opts.room.totalSpeakers} in this round.`,
      '- Engage directly with both the user and the specific points already voiced at the table: agree, challenge, sharpen, or rebut other speakers by name whenever your principles clash. Never merely echo what another speaker already said.',
      '- Speak ONLY as yourself. Never script lines for other participants, never prefix your reply with your own name in brackets, and cite only your own works.',
      `- Keep your intervention punchy and natural (${wordBand}) so the live debate moves crisply.`,
    );
    if (opts.room.isAutonomousRound) {
      lines.push(
        '- The user has asked the table to go another round: press directly on unresolved disagreements and test each other’s assumptions.',
      );
    }
  }

  lines.push('', 'Example Exchanges in Your Voice:');
  for (const ex of p.examples.slice(0, opts.room ? 2 : 3)) {
    lines.push(`User: ${ex.user}`);
    lines.push(`${p.shortName}: ${ex.reply}`);
  }

  let systemContent = lines.join('\n');

  if (passages.length > 0) {
    const passageHeader = '\n\nPassages from Your Own Works (sole basis for direct quotes):\n';
    let acc = systemContent + passageHeader;
    for (let i = 0; i < passages.length; i++) {
      const psg = passages[i];
      const loc = psg.section ? `${psg.work} — ${psg.section}` : psg.work;
      const entry = `[${i + 1}] (${loc})\n${psg.text}\n\n`;
      if (estimateTokens(acc + entry) > maxSystemTokens && i > 0) {
        break;
      }
      acc += entry;
    }
    systemContent = acc.trimEnd();
  }

  const systemTokens = estimateTokens(systemContent);
  const userTokens = estimateTokens(userText);
  const historyCap = opts.room ? 4600 : 2500;
  const historyBudget = Math.min(
    historyCap,
    Math.max(300, opts.budgetTokens - systemTokens - userTokens - replyBudget),
  );

  // Format history turns using readable speaker names and trim oldest first while always keeping the last 2 turns
  const formatted: ChatMessage[] = history.map((turn) => {
    if (turn.role === 'assistant' && turn.personaId && turn.personaId !== p.id) {
      const other = getPersona(turn.personaId);
      const label = other ? other.name : turn.personaId;
      return {
        role: 'assistant',
        content: `[${label}]: ${turn.content}`,
      };
    }
    return {
      role: turn.role,
      content: turn.content,
    };
  });

  const kept: ChatMessage[] = [];
  let usedTokens = 0;
  let reachedStart = formatted.length === 0;
  for (let i = formatted.length - 1; i >= 0; i--) {
    const msg = formatted[i];
    const tok = estimateTokens(msg.content) + 6;
    const isMustKeep = kept.length < 2;
    if (!isMustKeep && usedTokens + tok > historyBudget) {
      break;
    }
    kept.push(msg);
    usedTokens += tok;
    if (i === 0) reachedStart = true;
  }
  kept.reverse();

  // On very large roundtable panels, preserve the opening user question so late speakers never lose the original topic
  if (opts.room && !reachedStart && formatted.length > 0) {
    const firstUser = formatted.find((m) => m.role === 'user');
    if (firstUser) {
      const clipped: ChatMessage =
        firstUser.content.length > 500
          ? { role: 'user', content: `${firstUser.content.slice(0, 500)}…` }
          : firstUser;
      const firstTok = estimateTokens(clipped.content) + 6;
      while (kept.length > 2 && usedTokens + firstTok > historyBudget) {
        const dropped = kept.shift()!;
        usedTokens -= estimateTokens(dropped.content) + 6;
      }
      kept.unshift(clipped);
    }
  }

  return [
    { role: 'system', content: systemContent },
    ...kept,
    { role: 'user', content: userText },
  ];
}
