import { distance, type Area, type Category, type Post } from './model.ts';
const key = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
function prefix(raw: string) {
  const token = raw
    .trim()
    .toUpperCase()
    .match(/^[A-Z]*[ -]?\d{3,}/)?.[0];
  return token && key(token);
}
export function alternatives(p: Post, feed: Post[]) {
  if (!p.mine || p.kind !== 'request' || p.demo || p.closed || p.accepted) return [];
  const code = key(p.code),
    name = key(p.name);
  const proposed = new Set(p.replies.map((r) => key(r.offer?.alternative?.part || '')));
  const family = prefix(p.code);
  return feed
    .flatMap((s) => {
      if (s.kind !== 'stock' || s.mine || s.demo || s.closed || s.accepted) return [];
      const other = key(s.code);
      let reason = '';
      if (code && other === code) {
        if (s.quantity < p.quantity) reason = 'Partial supply · same code';
      } else if (other && proposed.has(other) && s.category === p.category) {
        reason = 'Matches a supplier proposal';
      } else if (code && other && s.category === p.category && s.category !== 'Other') {
        if (family && family === prefix(s.code)) reason = 'Shared code prefix · ' + family;
        else if (
          !(family && /^[A-Z]*\d{3,}/.test(other)) &&
          name.length >= 6 &&
          key(s.name) === name
        )
          reason = 'Same product name · different code';
      }
      return reason ? [{ item: s, reason, partial: s.quantity < p.quantity }] : [];
    })
    .sort(
      (a, b) =>
        Number(a.partial) - Number(b.partial) ||
        distance(p.area, a.item) - distance(p.area, b.item),
    );
}
type Shop = {
  name: string;
  area: Area;
  categories: Category[];
  work: string;
  url: string;
  phone?: string;
};
const shops: Shop[] = [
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
export function repairLeads(p: Post) {
  return shops
    .filter((s) => s.categories.includes(p.category))
    .sort((a, b) => distance(p.area, a) - distance(p.area, b));
}
export function maps(area: Area, query: string) {
  return (
    'https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent(query + ', ' + area + ', Nagpur, Maharashtra')
  );
}
