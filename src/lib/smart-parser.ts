import { validDay } from "./date-utils";

export interface ParsedTaskItem {
  rawLine: string;
  /** YYYY-MM-DD, or "" when the notes have a day that does not exist, such as 31/02. */
  date: string;
  clientId: string | null;
  clientName: string;
  /** The name as typed in the notes when it is not a known client; null if none was given. */
  sourceName: string | null;
  description: string;
  durationMins: number;
  isDefaultDuration: boolean;
  /** A time in the text that was read as part of the work, not as the time spent. */
  ignoredTime: string | null;
  matched: boolean;
}

interface ClientRef {
  id: string;
  name: string;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The date on a date line; "" when it is written as a date but no such day exists; null otherwise. */
function tryParseDateLine(line: string): string | null {
  const cleaned = line.trim().replace(/^#+\s*/, "").replace(/\s*[:\-–]+$/, "");
  let parts: [year: number, month: number, day: number] | null = null;

  // DD/MM/YYYY, DD-MM-YYYY or DD.MM.YYYY
  const dmy = cleaned.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4}|\d{2})$/);
  if (dmy) parts = [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])];

  // "03 Dec 2026", "3 December 26" or "3rd Dec, 2026"
  const text = cleaned.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4}|\d{2})$/);
  const month = text ? MONTHS.indexOf(text[2].slice(0, 3).toLowerCase()) + 1 : 0;
  if (text && month) parts = [Number(text[3]), month, Number(text[1])];

  // YYYY-MM-DD
  const ymd = cleaned.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (ymd) parts = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];

  if (!parts) return null;
  const [year, m, d] = parts;
  const two = (n: number) => String(n).padStart(2, "0");
  return validDay(`${year < 100 ? year + 2000 : year}-${two(m)}-${two(d)}`) ?? "";
}

const HOURS = "(?:hours?|hrs?|h)";
const MINUTES = "(?:minutes?|mins?|m)";
/** "1:30 hrs", "1/2 hr", "1.5 hrs", "1 hr 30 min", "1h30m" or "45 min". */
const TIME = new RegExp(
  `(?<![\\w.,/:])(?:(\\d+):([0-5]\\d)\\s*${HOURS}|(\\d+)/([1-9]\\d*)\\s*${HOURS}|` +
    `(\\d+(?:\\.\\d+)?)\\s*${HOURS}(?:(?:\\s*(?:and|&|,))?\\s*(\\d+)\\s*${MINUTES})?|(\\d+(?:\\.\\d+)?)\\s*(${MINUTES}))(?![a-z0-9])`,
  "gi"
);
/** Words that make a time part of the sentence: "every 24 hrs", "within 2 hours". */
const NOT_SPENT = /\b(?:every|each|within|in|after|before|last|next|past|under|than|until|upto|up to|down for|per)\s*$/i;

/**
 * The time spent, as opposed to a number that is part of the work ("24 hrs downtime"). It counts
 * when it stands apart: in brackets, at the end of a line, before a separator at the start, or
 * after a word such as "took". Anything else is left in the text and reported as ignoredTime.
 */
function extractDuration(
  text: string,
  defaultMins: number
): { mins: number; isDefault: boolean; cleanedText: string; ignoredTime: string | null } {
  // Blank out links, keeping positions, so numbers inside them are never read.
  const source = text.replace(/(?:https?:\/\/|www\.)\S+/gi, (url) => "_".repeat(url.length));
  let ignoredTime: string | null = null;
  let best: { mins: number; start: number; end: number; rank: number } | null = null;

  for (const m of source.matchAll(TIME)) {
    let start = m.index;
    let end = start + m[0].length;
    const mins = Math.round(
      m[1] ? Number(m[1]) * 60 + Number(m[2])
      : m[3] ? (Number(m[3]) / Number(m[4])) * 60
      : m[5] ? Number(m[5]) * 60 + Number(m[6] || 0)
      : Number(m[7])
    );
    const before = source.slice(0, start);
    const after = source.slice(end);
    // "300 m" is a length; "30m" is a time.
    const metres = m[8]?.toLowerCase() === "m" && /\s/.test(m[0]);

    const open = before.match(/[([]\s*(?:(?:time|approx\.?|total|around|about|~)\s*[:\-]?\s*)?$/i);
    const close = after.match(/^\s*(?:approx\.?|total|only)?\s*[)\]]/i);
    const lead = before.match(/(?:^|[\s\-–:,|])(?:time(?:\s+(?:spent|taken))?|took|taken|spent|duration)\s*[:=\-–]?\s*$/i);
    let rank = 0;
    if (open && close) {
      rank = 4;
      start -= open[0].length;
      end += close[0].length;
    } else if (metres || NOT_SPENT.test(before)) {
      rank = 0;
    } else if (lead) {
      rank = 3;
      start -= lead[0].length;
    } else if (/^[\s.,;]*(?:\n|$)/.test(after)) {
      rank = 2;
    } else if (/(?:^|\n)\s*$/.test(before) && /^\s*[-–:|]/.test(after)) {
      rank = 1;
    }
    if (mins <= 0) continue;
    if (rank === 0) ignoredTime ??= m[0];
    // On a tie the later one wins: the time normally closes the line.
    else if (!best || rank >= best.rank) best = { mins, start, end, rank };
  }

  if (!best) return { mins: defaultMins, isDefault: true, cleanedText: text.trim(), ignoredTime };
  const cleanedText = `${text.slice(0, best.start)} ${text.slice(best.end)}`
    .replace(/[ \t]{2,}/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .replace(/^\s*[-–:|]+\s*/, "")
    .replace(/\s*[-–:|,]+\s*$/, "")
    .replace(/\s+\.$/, ".")
    .trim();
  return { mins: best.mins, isDefault: false, cleanedText: cleanedText || text.trim(), ignoredTime: null };
}

function stripDomain(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.(com|co\.in|in|net|org|io|co|biz|info)$/i, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .trim();
}

function compact(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function tidy(text: string): string {
  return text.replace(/^[\s:\-–]+/, "").replace(/\s{2,}/g, " ").trim();
}

/** "praj: fix", "ador - fix" or "ador- fix". The label is what comes before the separator. */
function splitLabel(text: string): { label: string; rest: string } | null {
  const m = text.match(/^([^:–\n]{2,60}?)(?:\s*[:–]\s*|\s*-\s+)([\s\S]+)$/);
  if (!m || m[1].trim().split(/\s+/).length > 5) return null;
  return { label: m[1].trim(), rest: m[2].trim() };
}

/** Client whose name is spelled out by the first one to four words of the text. */
function matchLeadingName(text: string, clients: ClientRef[]): { client: ClientRef; rest: string } | null {
  const words = [...text.matchAll(/[^\s:–,]+/g)].slice(0, 4);
  // Longest first, so "praj hipurity" is not taken for "praj".
  for (let k = words.length; k >= 1; k--) {
    const last = words[k - 1];
    const end = last.index + last[0].length;
    const lead = text.slice(0, end);
    const full = compact(lead);
    const base = compact(stripDomain(lead));
    const client = clients.find((c) => {
      const cBase = compact(stripDomain(c.name));
      return cBase.length >= 3 && (compact(c.name) === full || cBase === base);
    });
    if (client) return { client, rest: tidy(text.slice(end)) };
  }
  return null;
}

/**
 * Short or extended forms ("ador" -> adorwelding.com). Only safe on text the user wrote as a
 * client name; ordinary words such as "the" would otherwise match theviberealty.com.
 */
function matchShortName(label: string, clients: ClientRef[]): ClientRef | null {
  const typed = compact(stripDomain(label));
  if (typed.length < 3) return null;
  const startsWithTyped = clients.filter((c) => compact(stripDomain(c.name)).startsWith(typed));
  if (startsWithTyped.length > 0) return startsWithTyped.length === 1 ? startsWithTyped[0] : null;
  const extended = clients
    .map((c) => ({ c, base: compact(stripDomain(c.name)) }))
    .filter(({ base }) => base.length >= 6 && typed.startsWith(base))
    .sort((a, b) => b.base.length - a.base.length);
  return extended[0]?.c ?? null;
}

/** A client named somewhere inside the text. Two different clients is ambiguous, so no match. */
function matchMention(text: string, clients: ClientRef[]): { client: ClientRef; rest: string } | null {
  const find = (source: string, name: (c: ClientRef) => string) =>
    clients.flatMap((client) => {
      const n = name(client);
      if (n.length < 3) return [];
      const m = source.match(new RegExp(`(?<![a-z0-9])${n}(?![a-z0-9])`, "i"));
      return m && m.index !== undefined ? [{ client, index: m.index, length: m[0].length }] : [];
    });

  let hits = find(text, (c) => escapeRegExp(c.name.trim().toLowerCase().replace(/\.+$/, "")));
  if (hits.length === 0) {
    // Blank out links (same length, so positions still line up) before looking for bare names.
    const noLinks = text.replace(/https?:\/\/\S+/gi, (url) => " ".repeat(url.length));
    hits = find(noLinks, (c) => stripDomain(c.name).replace(/\s+/g, "\\s+"));
  }
  if (hits.length !== 1) return null;
  const { client, index, length } = hits[0];
  return { client, rest: tidy(`${text.slice(0, index)} ${text.slice(index + length)}`) };
}

/** For text written as a client name, e.g. the "1) name" header. */
function matchClientName(name: string, clients: ClientRef[]): ClientRef | null {
  return (
    matchLeadingName(name, clients)?.client ??
    matchShortName(name, clients) ??
    matchMention(name, clients)?.client ??
    null
  );
}

/** For a task line that may or may not name its client. */
function matchTaskText(
  text: string,
  clients: ClientRef[]
): { client: ClientRef | null; rest: string; sourceName: string | null } {
  const leading = matchLeadingName(text, clients);
  if (leading) return { client: leading.client, rest: leading.rest || text, sourceName: null };

  const labelled = splitLabel(text);
  if (labelled) {
    const client = matchShortName(labelled.label, clients);
    if (client) return { client, rest: labelled.rest, sourceName: null };
  }

  const mention = matchMention(text, clients);
  if (mention) return { client: mention.client, rest: mention.rest || text, sourceName: null };
  return { client: null, rest: text, sourceName: null };
}

export function parseSmartTasks(
  rawText: string,
  clients: ClientRef[],
  defaultMins = 45
): ParsedTaskItem[] {
  let currentDate = toIsoDate(new Date());
  /** Set by a "1) name" line. An unknown name keeps client null and is never guessed from task text. */
  let header: { name: string; client: ClientRef | null } | null = null;
  let taskLines: string[] = [];
  type TaskKind = "numbered" | "bullet" | "plain";
  let taskKind = "plain" as TaskKind;
  const results: ParsedTaskItem[] = [];

  const flushTask = () => {
    const fullText = taskLines.join("\n").trim();
    taskLines = [];
    if (!fullText) return;

    const { mins, isDefault, cleanedText, ignoredTime } = extractDuration(fullText, defaultMins);
    const found = header
      ? { client: header.client, rest: cleanedText, sourceName: header.client ? null : header.name }
      : matchTaskText(cleanedText, clients);

    results.push({
      rawLine: fullText,
      date: currentDate,
      clientId: found.client?.id ?? null,
      clientName: found.client?.name ?? found.sourceName ?? "Unmatched Client",
      sourceName: found.sourceName,
      description: found.rest,
      durationMins: mins,
      isDefaultDuration: isDefault,
      ignoredTime,
      matched: Boolean(found.client),
    });
  };

  const startTask = (kind: TaskKind, text: string) => {
    flushTask();
    taskKind = kind;
    taskLines = [text.trim()];
  };

  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();

    // 1. Empty lines, separators (====, ----) and bare bullets
    if (!trimmed || /^[=\-_]{4,}$/.test(trimmed) || /^[-*•]$/.test(trimmed)) continue;

    // 2. Date line (e.g. 1-12-26, 03/12/2026)
    const parsedDate = tryParseDateLine(trimmed);
    if (parsedDate !== null) {
      flushTask();
      header = null;
      currentDate = parsedDate;
      continue;
    }

    // 3. Client header (e.g. "1) hegadvancedmaterials -"), optionally with a task on the same line
    const headerMatch = trimmed.match(/^\d+\)\s*(.*)$/);
    if (headerMatch) {
      flushTask();
      const text = headerMatch[1].replace(/[\s\-–:]+$/, "").trim();
      if (!text) {
        header = null;
        continue;
      }
      const inline = splitLabel(text);
      const name = inline ? inline.label : text;
      header = { name, client: matchClientName(name, clients) };
      if (inline) startTask("plain", inline.rest);
      continue;
    }

    // 4. Numbered task (e.g. "1. PFA document...")
    const numbered = trimmed.match(/^\d+\.\s+(.+)$/);
    if (numbered) {
      startTask("numbered", numbered[1]);
      continue;
    }

    // 5. Bullet: a task of its own, unless it is a sub-point of a numbered task
    const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bullet && !(taskLines.length > 0 && taskKind === "numbered")) {
      startTask("bullet", bullet[1]);
      continue;
    }

    // 6. Anything else continues the open task, or starts one, so no line is ever dropped
    if (taskLines.length === 0) {
      startTask("plain", trimmed);
      continue;
    }
    const label = !header && taskKind !== "numbered" ? splitLabel(trimmed) : null;
    if (label && matchClientName(label.label, clients)) startTask("plain", trimmed);
    else taskLines.push(trimmed);
  }

  flushTask();
  return results;
}
