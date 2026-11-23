// Spot teams whose club looks wrong for their name ("Auburn A" listed under club "Anderson").

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

/** The name without its trailing team marker: "Auburn A" → "auburn", "Mizuno 16 Black" stays. */
export function namePrefix(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length > 1 && /^([a-z]|\d{1,2}[a-z]?|[ivx]+)$/i.test(parts.at(-1)!)) parts.pop();
  return parts.join(" ").toLowerCase();
}

/**
 * For each team (by index) whose club seems wrong, the club it probably belongs to.
 * Flags a team when its siblings (same name minus the trailing letter/number) mostly list another
 * club, or when its club shares no word with its name but another club in the list does.
 */
export function clubMismatches(teams: { name: string; club: string | null }[]): Map<number, string> {
  const out = new Map<number, string>();
  const clubs = [...new Set(teams.map((t) => t.club?.trim()).filter((c): c is string => !!c))];
  const byPrefix = new Map<string, number[]>();
  teams.forEach((t, i) => {
    const p = namePrefix(t.name);
    byPrefix.set(p, [...(byPrefix.get(p) ?? []), i]);
  });
  teams.forEach((t, i) => {
    const club = t.club?.trim();
    if (!club) return;
    // Siblings: majority club among teams with the same prefix.
    const sib = (byPrefix.get(namePrefix(t.name)) ?? []).filter((j) => j !== i).map((j) => teams[j]!.club?.trim()).filter((c): c is string => !!c);
    if (sib.length) {
      const counts = new Map<string, number>();
      for (const c of sib) counts.set(c, (counts.get(c) ?? 0) + 1);
      const [top, n] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
      if (top.toLowerCase() !== club.toLowerCase() && n > sib.length / 2) {
        out.set(i, top);
        return;
      }
    }
    // No word in common with its own club, but another club matches the name.
    const nw = words(namePrefix(t.name));
    const shares = (c: string) => words(c).some((w) => nw.includes(w));
    if (!shares(club)) {
      const better = clubs.find((c) => c.toLowerCase() !== club.toLowerCase() && shares(c));
      if (better) out.set(i, better);
    }
  });
  return out;
}
