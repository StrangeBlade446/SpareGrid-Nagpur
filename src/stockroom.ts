import { categories, inferCategory, samples, type Category } from './model.ts';

export type Source = 'Label' | 'Vision' | 'Manual' | 'Sample';
export type Entry = {
  name: string;
  code: string;
  quantity: number;
  category: Category;
  location: string;
  details: string;
  source: Source;
};
export type RecordRow = Entry & { id: string; verified: number; revision: number };
export const blank = (source: Source = 'Manual'): Entry => ({
  name: '',
  code: '',
  quantity: 0,
  category: 'Other',
  location: '',
  details: '',
  source,
});
export function fold(text: string) {
  return text
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}\p{M}]/gu, '');
}
export function identity(e: Entry) {
  return JSON.stringify([
    e.source === 'Sample',
    e.code.trim() ? 'code' : 'name',
    fold(e.code.trim() || e.name),
    fold(e.location),
  ]);
}
export function contains(e: Entry, query: string) {
  const data = [e.name, e.code, e.category, e.details, e.location].map(fold).join(' ');
  return (
    data.replaceAll(' ', '').includes(fold(query)) ||
    query
      .trim()
      .split(/\s+/)
      .every((t) => data.includes(fold(t)))
  );
}
export type Line = { text: string; confidence: number; box?: number[] };
export type Candidate = { target?: RecordRow; entry: Entry; lines: Line[]; reason: string };
const idLabel =
  /\b(?:P\s*\/\s*N|PART\s*(?:NO\.?|NUMBER|#)|MODEL|SKU|ITEM\s*NO\.?|CODE)\s*[:#=-]?\s*([A-Z0-9][A-Z0-9.\-/]{1,63})/i;
const locationLabel =
  /\b(?:RACK|SHELF|ROW|BIN|AISLE|DRAWER|ZONE|BLOCK)\s*[:#-]?\s*[A-Z0-9]+(?:[-/][A-Z0-9]+)*/gi;
const qtyLabel =
  /\b(?:QTY|QUANTITY|COUNT|UNITS|PCS)\s*[:.=-]?\s*(\d{1,5})\b|\b(\d{1,5})\s*(?:PCS|UNITS|PIECES)\b/i;
const known = samples.map((s) => ({ ...s, normalized: fold(s.code) }));
const nameLabel =
  /\b(bearings?|belts?|valves?|sensors?|switch(?:es)?|gears?|contactors?|relays?|motors?|chains?|cylinders?|couplings?|gaskets?|washers?|flanges?|bolts?|filters?|fuses?|pumps?|pulleys?|seals?)\b/i;
const unitTokenRx =
  /^(?:[X×]\d+|\d+(?:\.\d+)?(?:MM|CM|M|IN|INCH|VAC|VDC|V|HZ|KW|HP|RPM|AMP|A|W|BAR|PSI|KG|GM|G|ML|L|OHM|UF|PCS|UNITS|PIECES|QTY))$/;
const dimensionRx =
  /\b\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?(?:\s*[x×]\s*\d+(?:\.\d+)?)?\s*(?:mm|cm|m|in|inch)?\b/gi;
const strayAxisRx = /\b[x×]\s*\d+(?:\.\d+)?\s*(?:mm|cm|m|in|inch)?\b/gi;
function codeFor(text: string) {
  // Join a split seal suffix only when the label has a bearing-style number.
  text = text.replace(/\b([0-9]{4})\s*[- ]\s*(2RS|RS|2Z|ZZ|C3)\b/gi, '$1-$2');
  const label = text.match(idLabel)?.[1];
  if (label) return label.toUpperCase();
  const cleaned = text
    .replace(locationLabel, ' ')
    .replace(qtyLabel, ' ')
    .replace(dimensionRx, ' ')
    .replace(strayAxisRx, ' ');
  const lookup = known.find(
    (s) =>
      fold(cleaned).includes(s.normalized) &&
      cleaned
        .toUpperCase()
        .match(/[A-Z0-9.\-/×]+(?:\s+[A-Z0-9.\-/×]+)?/g)
        ?.some((t) => fold(t) === s.normalized),
  );
  const token = cleaned
    .toUpperCase()
    .match(/\b(?:[A-Z]{1,6}[-/]?\d{1,6}[A-Z0-9./-]*|\d{4,6}(?:-?[A-Z][A-Z0-9-]*)?)\b/g)
    ?.find((t) => !unitTokenRx.test(t));
  return lookup?.code || token || '';
}
function readGroup(lines: Line[], code: string, shared: string, source: Source): Candidate {
  const text = lines.map((l) => l.text).join(' ');
  const reference = known.find((s) => s.normalized === fold(code));
  const qty = text.match(qtyLabel);
  const location = text.match(locationLabel)?.join(' / ') || shared;
  const printedName =
    lines
      .find((l) => nameLabel.test(l.text))
      ?.text.replace(idLabel, '')
      .replace(qtyLabel, '')
      .replace(locationLabel, '')
      .replace(/^\s*(?:NAME|ITEM|PART)\s*[:=-]\s*/i, '')
      .trim() || '';
  const name = reference?.name || printedName.replace(code, '').trim();
  const specs = lines
    .filter((l) =>
      /\b(?:mm|hz|rpm|volt|steel|brass|seal(?:ed)?|bore|phase|dc|ac)\b|\d\s*(?:mm|v|kw|hz|rpm)\b/i.test(
        l.text,
      ),
    )
    .map((l) => l.text)
    .join(' · ');
  return {
    entry: {
      name: name.slice(0, 90),
      code: code.slice(0, 64),
      category: reference?.category || inferCategory(name || code),
      location: location.slice(0, 100),
      quantity: Number(qty?.[1] || qty?.[2] || 0),
      details: specs.slice(0, 500),
      source,
    },
    lines,
    reason: reference
      ? 'Part number matches reference catalogue'
      : code
        ? 'Part number read from label'
        : 'Check part identity',
  };
}
// A distinct part-number line anchors each draft. Never turn a part number into a count.
export function parseLines(input: Line[], source: Source = 'Label'): Candidate[] {
  const lines = input.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => l.text);
  const anchors = lines.map((l, i) => ({ i, code: codeFor(l.text) })).filter((a) => a.code);
  if (anchors.length < 2) return [readGroup(lines, anchors[0]?.code || '', '', source)];
  const prefix = lines
    .slice(0, anchors[0].i)
    .map((l) => l.text)
    .join(' ');
  const shared = prefix.match(locationLabel)?.join(' / ') || '';
  const starts = anchors.map(({ i }, n) =>
    n &&
    nameLabel.test(lines[i - 1].text) &&
    !codeFor(lines[i - 1].text) &&
    !qtyLabel.test(lines[i - 1].text)
      ? i - 1
      : i,
  );
  return anchors
    .slice(0, 25)
    .map(({ i, code }, n) =>
      readGroup(lines.slice(n ? starts[n] : 0, starts[n + 1]), code, shared, source),
    );
}
// Only reuse a prior identity when verified rows agree. Counts and bins always come from this scan.
export function recall(draft: Candidate, rows: RecordRow[]): Candidate {
  const code = fold(draft.entry.code);
  if (!code || draft.entry.source === 'Sample') return draft;
  const matches = rows.filter((r) => r.source !== 'Sample' && fold(r.code) === code);
  if (!matches.length) return draft;
  const first = matches[0];
  if (matches.some((r) => fold(r.name) !== fold(first.name) || r.category !== first.category))
    return { ...draft, reason: 'Conflicting records for this code · Check the name' };
  return {
    ...draft,
    entry: { ...draft.entry, name: first.name, category: first.category },
    reason: 'Part number matches your verified stock',
  };
}
export function toCsv(rows: RecordRow[]) {
  const cell = (v: string | number) => {
    const raw = String(v);
    return '"' + (/^\s*[=+@-]/.test(raw) ? "'" : '') + raw.replaceAll('"', '""') + '"';
  };
  return (
    '\uFEFF' +
    [
      ['Name', 'Code', 'Quantity', 'Details', 'Category', 'Location', 'Source', 'Verified UTC'],
      ...rows.map((e) => [
        e.name,
        e.code,
        e.quantity,
        e.details,
        e.category,
        e.location,
        e.source,
        new Date(e.verified).toISOString(),
      ]),
    ]
      .map((r) => r.map(cell).join(','))
      .join('\r\n')
  );
}
