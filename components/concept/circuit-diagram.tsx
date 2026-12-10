// "How it is wired": the block diagram drawn from data (lib/concept/circuit.ts
// does the layout). Power red, ground black, signal blue, data green dashed;
// blocks carry plain names only. The drawing stays left to right in Arabic too
// (labels are localised) and scrolls sideways inside its own box on a phone.
// No hooks and no messages: every string arrives as a prop.

import type { CircuitLayout, WireKind } from "@/lib/concept/circuit";

const WIRE_COLOURS: Record<WireKind, { stroke: string; dash?: string }> = {
  power: { stroke: "#DC2626" },
  ground: { stroke: "#1F2937" },
  signal: { stroke: "#2563EB" },
  data: { stroke: "#16A34A", dash: "7 6" },
};

export type WiringLabels = { title: string; aria: string; power: string; ground: string; signal: string; data: string };

export function WiringLegend({ labels }: { labels: WiringLabels }) {
  const items: [WireKind, string][] = [
    ["power", labels.power],
    ["ground", labels.ground],
    ["signal", labels.signal],
    ["data", labels.data],
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-steel">
      {items.map(([k, label]) => (
        <li key={k} className="flex items-center gap-1.5">
          <svg width="26" height="6" aria-hidden>
            <line
              x1="1"
              y1="3"
              x2="25"
              y2="3"
              stroke={WIRE_COLOURS[k].stroke}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={k === "data" ? "5 4" : undefined}
            />
          </svg>
          {label}
        </li>
      ))}
    </ul>
  );
}

export function CircuitDiagram({ layout, labels, rtl }: { layout: CircuitLayout; labels: WiringLabels; rtl: boolean }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={labels.title}>
      <div className="min-w-[640px]">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width="100%"
          role="img"
          aria-label={labels.aria}
          className="block"
          style={{ direction: "ltr", fontFamily: "inherit" }}
          data-testid="circuit-diagram"
        >
          {layout.wires.map((w, i) => (
            <path
              key={i}
              d={w.d}
              fill="none"
              stroke={WIRE_COLOURS[w.kind].stroke}
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={WIRE_COLOURS[w.kind].dash}
              data-wire={w.kind}
            />
          ))}
          {layout.boxes.map((b, i) => {
            const cx = b.x + b.w / 2;
            const cy = b.y + b.h / 2;
            return (
              <g key={i}>
                <rect
                  x={b.x}
                  y={b.y}
                  width={b.w}
                  height={b.h}
                  rx="10"
                  fill={b.accent ? "#E8F0FE" : "#fff"}
                  stroke={b.accent ? "#2563EB" : "#B8C4D4"}
                  strokeWidth={b.accent ? 2 : 1.5}
                />
                <text
                  x={cx}
                  y={b.note ? cy - 3 : cy + 5}
                  textAnchor="middle"
                  fontSize={b.fontSize}
                  fontWeight="600"
                  fill="#0E1B33"
                  direction={rtl ? "rtl" : "ltr"}
                >
                  {b.name}
                </text>
                {b.note && (
                  <text x={cx} y={cy + 16} textAnchor="middle" fontSize="12" fill="#55657D" direction={rtl ? "rtl" : "ltr"}>
                    {b.note}
                  </text>
                )}
              </g>
            );
          })}
          {layout.wireless && (
            <g>
              <circle cx={layout.wireless.cx} cy={layout.wireless.cy} r="12" fill="#fff" stroke="#16A34A" strokeWidth="2" />
              <path
                d={`M${layout.wireless.cx - 6} ${layout.wireless.cy + 1} a8 8 0 0 1 12 0 M${layout.wireless.cx - 3} ${layout.wireless.cy + 4} a4 4 0 0 1 6 0`}
                fill="none"
                stroke="#16A34A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <text
                x={layout.wireless.labelX}
                y={layout.wireless.labelY}
                fontSize="12"
                fontWeight="600"
                fill="#16A34A"
                direction={rtl ? "rtl" : "ltr"}
                // The label reads away from the controller: its left edge sits at labelX in both directions.
                textAnchor={rtl ? "end" : "start"}
              >
                {layout.wireless.label}
              </text>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
