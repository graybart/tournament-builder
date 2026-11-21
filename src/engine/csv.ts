// Parse pasted team lists. Accepts CSV or tab-separated (pasted from Google Sheets / Excel).

export interface ParsedTeamRow {
  /** 1-based source line, for error messages. */
  line: number;
  name: string;
  club: string;
  seed: number | null;
  pool: string | null;
  /** Division name or code (only from a headed paste). */
  division: string | null;
}

export interface ParseResult {
  rows: ParsedTeamRow[];
  errors: { line: number; message: string }[];
}

const HEADER_ALIASES: Record<string, keyof Omit<ParsedTeamRow, "line">> = {
  name: "name",
  team: "name",
  "team name": "name",
  club: "club",
  organization: "club",
  seed: "seed",
  rank: "seed",
  pool: "pool",
  division: "division",
  div: "division",
};

/** Split one line on commas or tabs, honoring double-quoted fields. */
export function splitLine(line: string, delim: "," | "\t"): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/**
 * Parse a pasted team list.
 * - With a header row: columns are matched by name (name/team, club, seed/rank, pool).
 * - Without a header: columns are name, club, seed, pool (all but name optional).
 * - A single-column paste is just team names.
 */
export function parseTeamList(input: string): ParseResult {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const nonEmpty = lines
    .map((text, i) => ({ text, line: i + 1 }))
    .filter((l) => l.text.trim() !== "");
  const errors: ParseResult["errors"] = [];
  if (nonEmpty.length === 0) return { rows: [], errors };

  const delim: "," | "\t" = nonEmpty.some((l) => l.text.includes("\t")) ? "\t" : ",";
  const first = splitLine(nonEmpty[0]!.text, delim).map((c) => c.toLowerCase());
  const hasHeader = first.some((c) => HEADER_ALIASES[c] === "name");

  let columns: (keyof Omit<ParsedTeamRow, "line"> | null)[];
  let body = nonEmpty;
  if (hasHeader) {
    columns = first.map((c) => HEADER_ALIASES[c] ?? null);
    body = nonEmpty.slice(1);
  } else {
    columns = ["name", "club", "seed", "pool"];
  }

  const rows: ParsedTeamRow[] = [];
  const seenNames = new Map<string, number>();
  for (const { text, line } of body) {
    const cells = splitLine(text, delim);
    const row: ParsedTeamRow = { line, name: "", club: "", seed: null, pool: null, division: null };
    cells.forEach((cell, i) => {
      const col = columns[i];
      if (!col || cell === "") return;
      if (col === "seed") {
        const n = Number(cell);
        if (Number.isInteger(n) && n > 0) row.seed = n;
        else errors.push({ line, message: `Seed "${cell}" isn't a positive whole number; ignored.` });
      } else if (col === "pool") {
        row.pool = cell;
      } else if (col === "division") {
        row.division = cell;
      } else {
        row[col] = cell;
      }
    });
    if (!row.name) {
      errors.push({ line, message: "Missing team name; row skipped." });
      continue;
    }
    const key = row.name.toLowerCase();
    if (seenNames.has(key)) {
      errors.push({ line, message: `Duplicate of line ${seenNames.get(key)} ("${row.name}"); row skipped.` });
      continue;
    }
    seenNames.set(key, line);
    rows.push(row);
  }
  return { rows, errors };
}
