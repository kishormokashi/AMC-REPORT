export interface ParsedTaskItem {
  rawLine: string;
  date: string; // YYYY-MM-DD
  clientId: string | null;
  clientName: string;
  description: string;
  durationMins: number;
  isDefaultDuration: boolean;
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

function tryParseDateLine(line: string): string | null {
  const cleaned = line.trim().replace(/^#+\s*/, "");
  // Match DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
  const dmy = cleaned.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]) - 1;
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const d = new Date(year, month, day);
    if (!Number.isNaN(d.getTime())) return toIsoDate(d);
  }

  // Match "03 Dec 2026" or "3 Dec 26"
  const textDate = cleaned.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{2,4})$/);
  if (textDate) {
    let year = Number(textDate[3]);
    if (year < 100) year += 2000;
    const d = new Date(`${textDate[1]} ${textDate[2]} ${year}`);
    if (!Number.isNaN(d.getTime())) return toIsoDate(d);
  }

  // Match YYYY-MM-DD
  const ymd = cleaned.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (ymd) {
    const d = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    if (!Number.isNaN(d.getTime())) return toIsoDate(d);
  }

  return null;
}

function extractDuration(text: string, defaultMins: number): { mins: number; isDefault: boolean; cleanedText: string } {
  // Avoid matching numbers inside URLs by stripping URLs temporarily for duration detection
  const textWithoutUrls = text.replace(/https?:\/\/\S+/gi, "");

  // Match combined "1 hr 30 min" or single "1.5 hr" / "15 min"
  const combined = textWithoutUrls.match(/\(?\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\s+(\d+)\s*(?:minutes?|mins?|m)\b\)?/i);
  if (combined) {
    const mins = Math.round(Number.parseFloat(combined[1]) * 60 + Number.parseInt(combined[2], 10));
    const cleanedText = text.replace(combined[0], "").replace(/\s*[-–:]\s*$/, "").replace(/\s{2,}/g, " ").trim();
    return { mins: mins > 0 ? mins : defaultMins, isDefault: false, cleanedText: cleanedText || text.trim() };
  }

  const regex = /\(?\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b\)?/i;
  const match = textWithoutUrls.match(regex);
  if (!match) {
    return { mins: defaultMins, isDefault: true, cleanedText: text.trim() };
  }

  const value = Number.parseFloat(match[1]);
  const unit = match[2].toLowerCase();
  const mins = unit.startsWith("h") ? Math.round(value * 60) : Math.round(value);
  const cleanedText = text
    .replace(match[0], "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s*[-–:]\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return {
    mins: mins > 0 ? mins : defaultMins,
    isDefault: false,
    cleanedText: cleanedText || text.trim(),
  };
}

function stripDomain(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.(com|co\.in|in|net|org|io|co|biz|info)$/i, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .trim();
}

function matchClient(text: string, clients: ClientRef[]): { client: ClientRef | null; remainingText: string } {
  const normalized = text.toLowerCase();

  // Sort by name length descending so longer specific names match first
  const sorted = [...clients].sort((a, b) => b.name.length - a.name.length);

  // 1. Exact full name match (e.g. "adorwelding.com")
  for (const client of sorted) {
    const cName = client.name.trim();
    if (!cName) continue;
    const idx = normalized.indexOf(cName.toLowerCase());
    if (idx !== -1) {
      const before = text.slice(0, idx);
      const after = text.slice(idx + cName.length);
      const remaining = `${before} ${after}`.replace(/^[\s:\-–]+/, "").replace(/\s{2,}/g, " ").trim();
      return { client, remainingText: remaining };
    }
  }

  // 2. Domain-stripped base name match (e.g. "adorwelding", "advik", "praj")
  for (const client of sorted) {
    const base = stripDomain(client.name);
    if (base.length < 3) continue;
    const regex = new RegExp(`\\b${base.replace(/\s+/g, "\\s+")}\\b`, "i");
    const match = text.match(regex);
    if (match && match.index !== undefined) {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      const remaining = `${before} ${after}`.replace(/^[\s:\-–]+/, "").replace(/\s{2,}/g, " ").trim();
      return { client, remainingText: remaining };
    }
  }

  // 3. Short-form / prefix / space-insensitive match (e.g. "ador" -> "adorwelding.com", "ador welding" -> "adorwelding.com")
  const compactText = normalized.replace(/[^a-z0-9]/g, "");
  for (const client of sorted) {
    const compactBase = stripDomain(client.name).replace(/\s+/g, "");
    if (compactBase.length >= 3 && compactText.includes(compactBase)) {
      return { client, remainingText: text };
    }
  }

  const words = text.split(/[\s:\-–,]+/).filter((w) => w.length >= 3);
  for (const word of words) {
    const wLower = word.toLowerCase();
    for (const client of sorted) {
      const base = stripDomain(client.name).replace(/\s+/g, "");
      if (base.length >= 4 && (base.startsWith(wLower) || wLower.startsWith(base))) {
        const idx = normalized.indexOf(wLower);
        const before = idx !== -1 ? text.slice(0, idx) : "";
        const after = idx !== -1 ? text.slice(idx + wLower.length) : text;
        const remaining = `${before} ${after}`.replace(/^[\s:\-–]+/, "").replace(/\s{2,}/g, " ").trim();
        return { client, remainingText: remaining || text };
      }
    }
  }

  // 4. 3-char brand prefix fallback (e.g. "hegadvancedmaterials" -> "hegltd.com" / "heglimited.com")
  const firstWord = (words[0] || "").toLowerCase();
  if (firstWord.length >= 3) {
    const prefix3 = firstWord.slice(0, 3);
    const prefixMatches = sorted.filter((c) =>
      stripDomain(c.name).replace(/\s+/g, "").startsWith(prefix3)
    );
    if (prefixMatches.length === 1) {
      return { client: prefixMatches[0], remainingText: text };
    }
  }

  return { client: null, remainingText: text };
}

export function parseSmartTasks(
  rawText: string,
  clients: ClientRef[],
  defaultMins = 45
): ParsedTaskItem[] {
  const lines = rawText.split(/\r?\n/);
  let currentDate = toIsoDate(new Date());
  let currentClient: ClientRef | null = null;
  let currentClientRaw = "";
  let currentTaskLines: string[] = [];
  const results: ParsedTaskItem[] = [];

  const flushTask = () => {
    if (currentTaskLines.length === 0) return;
    const fullText = currentTaskLines.join("\n").trim();
    if (!fullText || /^\d+\)\s*[-–:]?\s*$/.test(fullText)) {
      currentTaskLines = [];
      return;
    }

    const { mins, isDefault, cleanedText } = extractDuration(fullText, defaultMins);

    if (currentClient) {
      results.push({
        rawLine: fullText,
        date: currentDate,
        clientId: currentClient.id,
        clientName: currentClient.name,
        description: cleanedText,
        durationMins: mins,
        isDefaultDuration: isDefault,
        matched: true,
      });
    } else {
      const { client, remainingText } = matchClient(cleanedText, clients);
      results.push({
        rawLine: fullText,
        date: currentDate,
        clientId: client ? client.id : null,
        clientName: client ? client.name : currentClientRaw || "Unmatched Client",
        description: remainingText || cleanedText,
        durationMins: mins,
        isDefaultDuration: isDefault,
        matched: Boolean(client),
      });
    }
    currentTaskLines = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    // 1. Ignore empty lines or separator lines (====, ----)
    if (!trimmed || /^[=\-_]{4,}$/.test(trimmed)) {
      continue;
    }

    // 2. Date line (e.g. 1-12-26, 03/12/2026)
    const parsedDate = tryParseDateLine(trimmed);
    if (parsedDate) {
      flushTask();
      currentClient = null;
      currentClientRaw = "";
      currentDate = parsedDate;
      continue;
    }

    // 3. Client header line (e.g. "1) hegadvancedmaterials -")
    const clientHeaderMatch = trimmed.match(/^\d+\)\s*(.+?)\s*[-–:]?\s*$/);
    if (clientHeaderMatch) {
      flushTask();
      const candidateName = clientHeaderMatch[1].replace(/[-–:]+$/, "").trim();
      const { client } = matchClient(candidateName, clients);
      currentClient = client;
      currentClientRaw = candidateName;
      continue;
    }

    // 4. Numbered task start (e.g. "1. PFA document...")
    const numberedTaskMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (numberedTaskMatch) {
      flushTask();
      currentTaskLines.push(numberedTaskMatch[1].trim());
      continue;
    }

    // 5. Bullet task start (e.g. "- ador: bug fix")
    if (/^[-*•]\s+/.test(trimmed) && currentTaskLines.length === 0) {
      flushTask();
      currentTaskLines.push(trimmed.replace(/^[-*•]\s+/, "").trim());
      flushTask();
      continue;
    }

    // 6. Continuation line of current multi-line task
    if (currentTaskLines.length > 0) {
      currentTaskLines.push(trimmed);
    }
  }

  flushTask();
  return results;
}
