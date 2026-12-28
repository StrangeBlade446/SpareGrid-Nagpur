import { distance, type Area, type Category, type Post } from './model.ts';

const key = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

// Extract industrial SKU family series across bearings, contactors, valves, sensors, belts, motors and gears.
export function skuFamily(raw: string): string | null {
  const s = raw.trim().toUpperCase().replace(/×/g, 'X');
  if (!s) return null;
  // Bearing-style numeric series: 6205-2RS -> 6205, 6206-ZZ -> 6206
  const bearing = s.match(/^(\d{4,5})(?:[^0-9]|$)/);
  if (bearing) return bearing[1];
  // Digit + letter + 2+ digits series: 4V210-08 -> 4V210
  const valve = s.match(/^(\d[A-Z]\d{2,})(?:[-/\s]|$)/);
  if (valve) return key(valve[1]);
  // Contactor/relay series: LC1D09 / LC1D18 -> LC1D
  const alphaSeries = s.match(/^([A-Z]{2,}\d+[A-Z])(?:\d{2,}|[-/\s]|$)/);
  if (alphaSeries) return key(alphaSeries[1]);
  // Space-separated compound prefix: SC 40X100 -> SC40, HTD 5M-500 -> HTD5M
  const compound = s.match(/^([A-Z]{2,4}\s+\d+[A-Z]?)(?:[-/X\s]|$)/);
  if (compound) return key(compound[1]);
  // Delimited series: BV-25 -> BV, PR12-4DN -> PR12, IM-90L -> IM, M2-Z30 -> M2, AX-42 -> AX, 08B-1 -> 08B, LJ18A3-8-Z/BX -> LJ18A3
  const delimited = s.match(/^([A-Z0-9]{2,8})[-/\s]/);
  if (delimited && /[A-Z]/.test(delimited[1]) && delimited[1].length >= 2) return key(delimited[1]);
  // Fallback numeric prefix: ABC123-X -> ABC123
  const legacy = s.match(/^[A-Z]*[ -]?\d{3,}/)?.[0];
  return legacy ? key(legacy) : null;
}

type SpecProfile = {
  seal?: string;
  clearance?: string;
  voltage?: string;
  current?: string;
  power?: string;
  polarity?: string;
  portOrDim?: string;
};

function parseSpecs(text: string): SpecProfile {
  const u = text.toUpperCase().replace(/×/g, 'X');
  const seal = /\b2?RS(?:H|1)?\b|-2RS/.test(u)
    ? 'rubber seal (2RS)'
    : /\b2?ZZ\b|\b2Z\b|-ZZ/.test(u)
      ? 'metal shield (ZZ)'
      : /\bOPEN\b/.test(u)
        ? 'open (unsealed)'
        : undefined;
  const clearance = /\bC[234]\b|-C[234]/.exec(u)?.[0].replace('-', '');
  const voltage = /(\d+(?:\.\d+)?)\s*V\s*(AC|DC)?/.exec(u);
  const current = /(\d+(?:\.\d+)?)\s*A\b/.exec(u);
  const power = /(\d+(?:\.\d+)?)\s*(KW|HP)\b/.exec(u);
  const polarity = /\b(NPN|PNP)\b/.exec(u)?.[1];
  const portOrDim = /\b\d+(?:\.\d+)?\s*X\s*\d+(?:\.\d+)?(?:\s*X\s*\d+(?:\.\d+)?)?\s*(?:MM|IN)?\b|\b\d+(?:\/\d+)?\s*(?:INCH|IN|BSP|NPT)\b/.exec(u)?.[0]?.replace(/\s+/g, '');
  return {
    seal,
    clearance,
    voltage: voltage ? voltage[1] + 'V' + (voltage[2] ? ' ' + voltage[2] : '') : undefined,
    current: current ? current[1] + 'A' : undefined,
    power: power ? power[1] + ' ' + power[2] : undefined,
    polarity,
    portOrDim,
  };
}

export function specDiffWarnings(req: Pick<Post, 'code' | 'details' | 'name'>, alt: Pick<Post, 'code' | 'details' | 'name'>): string[] {
  const a = parseSpecs([req.code, req.details, req.name].join(' '));
  const b = parseSpecs([alt.code, alt.details, alt.name].join(' '));
  const out: string[] = [];
  if (a.seal && b.seal && a.seal !== b.seal) out.push('Seal differs: ' + a.seal + ' vs ' + b.seal);
  if (a.clearance !== b.clearance && (a.clearance || b.clearance))
    out.push('Clearance differs: ' + (a.clearance || 'standard') + ' vs ' + (b.clearance || 'standard'));
  if (a.voltage && b.voltage && a.voltage !== b.voltage)
    out.push('Voltage differs: ' + a.voltage + ' vs ' + b.voltage + ' — safety risk');
  if (a.current && b.current && a.current !== b.current)
    out.push('Current rating differs: ' + a.current + ' vs ' + b.current + ' — verify load');
  if (a.power && b.power && a.power !== b.power)
    out.push('Power rating differs: ' + a.power + ' vs ' + b.power);
  if (a.polarity && b.polarity && a.polarity !== b.polarity)
    out.push('Output polarity differs: ' + a.polarity + ' vs ' + b.polarity);
  if (a.portOrDim && b.portOrDim && a.portOrDim !== b.portOrDim)
    out.push('Size/port differs: ' + a.portOrDim + ' vs ' + b.portOrDim);
  return out;
}

export type AlternativeLead = {
  item: Post;
  reason: string;
  partial: boolean;
  warnings: string[];
};

export function alternatives(p: Post, feed: Post[]): AlternativeLead[] {
  if (!p.mine || p.kind !== 'request' || p.demo || p.closed || p.accepted) return [];
  const code = key(p.code),
    name = key(p.name);
  const proposed = new Set(p.replies.map((r) => key(r.offer?.alternative?.part || '')));
  const family = skuFamily(p.code);
  return feed
    .flatMap((s): AlternativeLead[] => {
      if (s.kind !== 'stock' || s.mine || s.demo || s.closed || s.accepted) return [];
      const other = key(s.code);
      const otherFamily = skuFamily(s.code);
      let reason = '';
      if (code && other === code) {
        if (s.quantity < p.quantity) reason = 'Partial supply · same code';
      } else if (other && proposed.has(other) && s.category === p.category) {
        reason = 'Matches a supplier proposal';
      } else if (code && other && s.category === p.category && s.category !== 'Other') {
        if (family && otherFamily && family === otherFamily)
          reason = 'Shared SKU family · ' + family;
        else if (
          !(family && otherFamily && family !== otherFamily) &&
          name.length >= 6 &&
          key(s.name) === name
        )
          reason = 'Same product name · different code';
      }
      if (!reason) return [];
      const warnings = specDiffWarnings(p, s);
      if (s.quantity < p.quantity) warnings.unshift('Short by ' + (p.quantity - s.quantity) + ' units');
      return [{ item: s, reason, partial: s.quantity < p.quantity, warnings }];
    })
    .sort(
      (a, b) =>
        Number(a.partial) - Number(b.partial) ||
        a.warnings.length - b.warnings.length ||
        distance(p.area, a.item) - distance(p.area, b.item),
    );
}
export type Shop = {
  name: string;
  area: Area;
  categories: Category[];
  work: string;
  url: string;
  phone?: string;
};
export const shops: Shop[] = [
  {
    name: 'Shahji Industries',
    area: 'Hingna MIDC',
    categories: ['Motors', 'Electrical', 'Gears', 'Bearings'],
    work: 'Motor rewinding, gear work and motor bearing housings',
    phone: '+919922141099',
    url: 'https://www.shahjiindustries.com/Products-Services.html',
  },
  {
    name: 'Sunil Electricals',
    area: 'Hingna MIDC',
    categories: ['Motors', 'Electrical'],
    work: 'Motor rewinding and pump repairs',
    phone: '+919271279769',
    url: 'https://sunilelectricals.github.io/-sunil-electricals-website/',
  },
  {
    name: 'Shree Jagdamba Hydropneumatic Inc.',
    area: 'Butibori MIDC',
    categories: ['Valves', 'Pneumatics'],
    work: 'Cylinder service and hydraulic valve overhauls',
    phone: '+919372072041',
    url: 'https://www.jhydro.in/hydraulic-pneumatic-cylinder-repairs-services.php',
  },
  {
    name: 'Samarth Electrocare',
    area: 'Nagpur Central',
    categories: ['Electrical', 'Sensors'],
    work: 'Industrial electronics and drive diagnostics',
    url: 'https://samarthelectrocare.com/test-repair-centre-division/',
  },
  {
    name: 'Reena Mechanicals',
    area: 'Hingna MIDC',
    categories: ['Belts', 'Chains'],
    work: 'Conveyor systems and spares · ask for a repair referral',
    url: 'https://www.reenamechanicals.co.in/',
  },
];
export function repairLeads(p: Pick<Post, 'area' | 'category'>) {
  return shops
    .filter((s) => s.categories.includes(p.category))
    .sort((a, b) => distance(p.area, a) - distance(p.area, b));
}
export function coverageNote(area: Area, category: Category) {
  const local = shops.some((s) => s.area === area && s.categories.includes(category));
  if (local) return '';
  return (
    'No verified ' +
    category.toLowerCase() +
    ' workshop on file directly inside ' +
    area +
    ' yet — nearest listed shops or Google Maps results are shown.'
  );
}
export function maps(area: Area, query: string) {
  return (
    'https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent(query + ', ' + area + ', Nagpur, Maharashtra')
  );
}
