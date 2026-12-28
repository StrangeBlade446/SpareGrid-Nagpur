import { useState } from 'react';
import { MapPin, ArrowUpRight, Wrench, Package } from 'lucide-react';
import { areas, areaCoords, distance, rangeLabel, type Area, type Post } from './model';
import { shops, maps } from './options';

export function NagpurMap({
  origin,
  items,
  board,
  onSelectPost,
  onFilterArea,
}: {
  origin: Area;
  items: Post[];
  board: boolean;
  onSelectPost: (p: Post) => void;
  onFilterArea: (area: Area) => void;
}) {
  const [selected, setSelected] = useState<Area>(origin);
  const byArea = new Map<Area, Post[]>();
  for (const a of areas) byArea.set(a, []);
  for (const p of items) byArea.get(p.area)?.push(p);

  const selectedPosts = byArea.get(selected) || [];
  const selectedShops = shops.filter((s) => s.area === selected);

  return (
    <div className="sg-map-layout">
      <div className="sg-map-board">
        <div className="sg-map-head">
          <span>Nagpur industrial cluster map (schematic · area centroids)</span>
          <a
            href={maps(selected, board ? 'industrial supplier' : 'industrial spare parts')}
            target="_blank"
            rel="noreferrer"
          >
            Open in Google Maps <ArrowUpRight size={14} />
          </a>
        </div>
        <svg
          viewBox="0 0 100 100"
          className="sg-map-svg"
          role="img"
          aria-label="Schematic map of six Nagpur industrial areas showing item counts"
        >
          <defs>
            <pattern id="sg-grid" width="8" height="8" patternUnits="userSpaceOnUse">
              <path d="M 8 0 L 0 0 0 8" fill="none" stroke="#dde1e6" strokeWidth="0.3" />
            </pattern>
          </defs>
          <rect width="100" height="100" fill="url(#sg-grid)" />
          {/* Approximate highway / MIDC corridor guides */}
          <path
            d="M 28 39 L 58 45 L 76 35 M 26 58 L 58 45 L 47 67 L 35 84 M 26 58 L 28 39 M 26 58 L 47 67"
            fill="none"
            stroke="#c9cfd6"
            strokeWidth="0.9"
            strokeDasharray="2 1.8"
          />
          <circle
            cx={areaCoords[origin].x}
            cy={areaCoords[origin].y}
            r="14"
            fill="#d642060d"
            stroke="#d6420644"
            strokeWidth="0.45"
            strokeDasharray="1.5 1.5"
          />
          {areas.map((a) => {
            const pt = areaCoords[a];
            const count = byArea.get(a)?.length || 0;
            const shopCount = shops.filter((s) => s.area === a).length;
            const isSelected = a === selected;
            const isOrigin = a === origin;
            const labelAlign = pt.x > 65 ? 'end' : 'start';
            const labelX = pt.x > 65 ? pt.x - 4.2 : pt.x + 4.2;
            return (
              <g
                key={a}
                className="sg-map-pin"
                tabIndex={0}
                role="button"
                aria-label={`${a}: ${count} ${board ? 'requests' : 'listings'}, ${shopCount} workshops`}
                onClick={() => setSelected(a)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(a);
                  }
                }}
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 4.3 : count > 0 ? 3.5 : 2.5}
                  fill={isSelected ? '#d64206' : count > 0 ? '#191b1e' : '#8a9199'}
                  stroke="#fff"
                  strokeWidth="1.2"
                />
                {isOrigin && (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="6.2"
                    fill="none"
                    stroke="#d64206"
                    strokeWidth="0.6"
                  />
                )}
                {count > 0 && (
                  <text
                    x={pt.x}
                    y={pt.y + 1.1}
                    textAnchor="middle"
                    fontSize="2.7"
                    fontWeight="700"
                    fill="#fff"
                    pointerEvents="none"
                  >
                    {count}
                  </text>
                )}
                <text
                  x={labelX}
                  y={pt.y - 0.6}
                  textAnchor={labelAlign}
                  fontSize="3.1"
                  fontWeight={isSelected ? '700' : '600'}
                  fill={isSelected ? '#b83704' : '#191b1e'}
                  pointerEvents="none"
                >
                  {a}
                </text>
                <text
                  x={labelX}
                  y={pt.y + 2.8}
                  textAnchor={labelAlign}
                  fontSize="2.2"
                  fill="#5e636c"
                  pointerEvents="none"
                >
                  {rangeLabel(distance(origin, { area: a }))}
                </text>
              </g>
            );
          })}
        </svg>
        <p className="sg-map-foot">
          Area positions and distances are approximate estimates for sorting—confirm exact gate
          addresses with the supplier before dispatch.
        </p>
      </div>

      <aside className="sg-map-side">
        <div className="sg-map-side-head">
          <div>
            <h3>
              <MapPin size={17} /> {selected}
            </h3>
            <small>
              {rangeLabel(distance(origin, { area: selected }))} from {origin} ·{' '}
              {selectedPosts.length} {board ? 'requests' : 'listings'}
            </small>
          </div>
          <button className="btn outline" onClick={() => onFilterArea(selected)}>
            Set origin
          </button>
        </div>

        <div className="sg-map-list">
          {selectedPosts.length ? (
            selectedPosts.map((p) => (
              <button key={p.id} className="sg-map-item" onClick={() => onSelectPost(p)}>
                <div>
                  <strong>
                    {p.name}
                    {p.demo ? ' · Preview' : ''}
                  </strong>
                  <span>
                    {p.code || p.category} · {p.company}
                  </span>
                </div>
                <b>
                  {p.quantity} {p.quantity === 1 ? 'unit' : 'units'}
                </b>
              </button>
            ))
          ) : (
            <p className="sg-map-empty">
              <Package size={16} /> No matching {board ? 'requests' : 'stock'} in {selected}.
            </p>
          )}
        </div>

        <div className="sg-map-shops">
          <h4>
            <Wrench size={15} /> Listed workshops ({selectedShops.length})
          </h4>
          {selectedShops.length ? (
            selectedShops.map((s) => (
              <div key={s.name} className="sg-map-shop">
                <strong>{s.name}</strong>
                <span>{s.work}</span>
                <a href={s.url} target="_blank" rel="noreferrer">
                  Services <ArrowUpRight size={13} />
                </a>
              </div>
            ))
          ) : (
            <p className="sg-map-empty">
              No verified workshop on file inside {selected} yet.{' '}
              <a href={maps(selected, 'industrial repair workshop')} target="_blank" rel="noreferrer">
                Search Google Maps ↗
              </a>
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
