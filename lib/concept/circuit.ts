// Lays out the "How it is wired" block diagram from a concept's blocks:
// battery -> power -> controller on the left, the controller's sensors, lights
// and other outputs on the right, a motor driver (when there is one) under the
// controller feeding the motors, and the wireless link as a dashed line along
// the top. Pure geometry; components/concept/circuit-diagram.tsx draws it.
// The diagram always reads left to right (also in Arabic): only labels change.

import type { CircuitKind } from "./schema";

export type WireKind = "power" | "ground" | "signal" | "data";

export type LaidBox = {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  note: string;
  /** The controller is drawn in the accent colour. */
  accent: boolean;
  /** 15 normally, smaller for a long name so it stays inside the box. */
  fontSize: number;
};

export type CircuitLayout = {
  width: number;
  height: number;
  boxes: LaidBox[];
  wires: { d: string; kind: WireKind }[];
  wireless: { cx: number; cy: number; label: string; labelX: number; labelY: number } | null;
};

type Block = { kind: CircuitKind; name: string; note: string };

const CIRCUIT_WIDTH = 930;
const COL = { battery: 30, power: 235, ctrl: 470, right: 740 } as const;
const W = { battery: 140, power: 180, ctrl: 180, right: 170 } as const;
const ROW = 60;
const STEP = 84;
const BUS = 700; // x where signal wires turn towards the right column

/** Shrinks the name font for long names; very long names are cut with an ellipsis. */
export function fitLabel(name: string, boxWidth: number): { text: string; fontSize: number } {
  const per15 = boxWidth / 9; // ~characters that fit at 15px
  if (name.length <= per15) return { text: name, fontSize: 15 };
  const per13 = boxWidth / 7.6;
  if (name.length <= per13) return { text: name, fontSize: 13 };
  const max = Math.floor(per13) - 1;
  return { text: `${name.slice(0, max).trimEnd()}…`, fontSize: 13 };
}

function box(x: number, y: number, w: number, h: number, b: Block, accent = false): LaidBox {
  const fit = fitLabel(b.name, w - 16);
  return { x, y, w, h, name: fit.text, note: b.note, accent, fontSize: fit.fontSize };
}

/** Null when there is no controller block: without a centre there is nothing to wire. */
export function layoutCircuit(blocks: Block[]): CircuitLayout | null {
  const first = (k: CircuitKind) => blocks.find((b) => b.kind === k) ?? null;
  const ctrlBlock = first("controller");
  if (!ctrlBlock) return null;

  const battery = first("battery");
  const power = first("power");
  const driver = first("driver");
  const wireless = first("wireless");
  const motors = blocks.filter((b) => b.kind === "motor");
  const outputs = [
    ...blocks.filter((b) => b.kind === "sensor"),
    ...blocks.filter((b) => b.kind === "light"),
    ...blocks.filter((b) => b.kind === "other"),
    ...(driver ? [] : motors),
  ];

  const top = wireless ? 32 : 16;
  const boxes: LaidBox[] = [];
  const wires: CircuitLayout["wires"] = [];

  // Right column, fed by the controller.
  const outY = outputs.map((_, i) => top + i * STEP);
  const outBottom = outputs.length ? outY[outY.length - 1]! + ROW : top;

  // Controller spans its outputs (at least 100 high).
  const ctrl = { x: COL.ctrl, y: top + (wireless ? 8 : 0), w: W.ctrl, h: 0 };
  ctrl.h = Math.max(100, outBottom - ctrl.y - (outputs.length ? 4 : 0));
  boxes.push(box(ctrl.x, ctrl.y, ctrl.w, ctrl.h, ctrlBlock, true));

  outputs.forEach((b, i) => {
    const y = outY[i]!;
    boxes.push(box(COL.right, y, W.right, ROW, b));
    const cy = y + ROW / 2;
    const sy = Math.round(ctrl.y + ((i + 1) * ctrl.h) / (outputs.length + 1));
    wires.push({ kind: "signal", d: sy === cy ? `M${ctrl.x + ctrl.w} ${cy} H${COL.right}` : `M${ctrl.x + ctrl.w} ${sy} H${BUS} V${cy} H${COL.right}` });
  });

  // Driver under the controller, motors beside it.
  let drv: { x: number; y: number; w: number; h: number } | null = null;
  if (driver) {
    const y = Math.max(ctrl.y + ctrl.h + 50, outBottom + 24);
    drv = { x: COL.ctrl, y, w: W.ctrl, h: ROW };
    boxes.push(box(drv.x, drv.y, drv.w, drv.h, driver));
    const cx = ctrl.x + ctrl.w / 2;
    wires.push({ kind: "signal", d: `M${cx} ${ctrl.y + ctrl.h} V${drv.y}` });
    motors.forEach((m, i) => {
      const my = drv!.y + i * STEP;
      boxes.push(box(COL.right, my, W.right, ROW, m));
      const cy = my + ROW / 2;
      const dy = drv!.y + ROW / 2;
      wires.push({ kind: "signal", d: cy === dy ? `M${drv!.x + drv!.w} ${cy} H${COL.right}` : `M${drv!.x + drv!.w} ${dy} H${BUS} V${cy} H${COL.right}` });
    });
  }

  // Power on the left, level with the top of the controller.
  const py = ctrl.y + Math.min(ctrl.h, 130) / 2 - 40;
  const powerSource = power
    ? { x: COL.power, y: py, w: W.power, h: 70 }
    : battery
      ? { x: COL.power - 60, y: py, w: W.battery, h: 80 }
      : null;
  if (battery && power) {
    boxes.push(box(COL.battery, py, W.battery, 80, battery));
    wires.push({ kind: "power", d: `M${COL.battery + W.battery} ${py + 30} H${COL.power}` });
    wires.push({ kind: "ground", d: `M${COL.battery + W.battery} ${py + 50} H${COL.power}` });
  }
  if (powerSource) {
    boxes.push(box(powerSource.x, powerSource.y, powerSource.w, powerSource.h, (power ?? battery)!));
    const right = powerSource.x + powerSource.w;
    wires.push({ kind: "power", d: `M${right} ${py + 30} H${ctrl.x}` });
    wires.push({ kind: "ground", d: `M${right} ${py + 50} H${ctrl.x}` });
    if (drv) {
      const vx = powerSource.x + powerSource.w / 2;
      const bottom = powerSource.y + powerSource.h;
      wires.push({ kind: "power", d: `M${vx - 8} ${bottom} V${drv.y + 20} H${drv.x}` });
      wires.push({ kind: "ground", d: `M${vx + 8} ${bottom} V${drv.y + 40} H${drv.x}` });
    }
  }

  let wl: CircuitLayout["wireless"] = null;
  if (wireless) {
    const cx = ctrl.x + ctrl.w / 2;
    const end = CIRCUIT_WIDTH - 48;
    wires.push({ kind: "data", d: `M${cx} ${ctrl.y} V14 H${end - 14}` });
    wl = { cx: end, cy: 14, label: wireless.name, labelX: cx + 12, labelY: 31 };
  }

  const bottoms = boxes.map((b) => b.y + b.h);
  const height = Math.max(...bottoms) + 12;
  return { width: CIRCUIT_WIDTH, height, boxes, wires, wireless: wl };
}
