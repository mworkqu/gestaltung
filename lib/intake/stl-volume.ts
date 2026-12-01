/**
 * The volume of an STL model, read from the file itself. Pure: bytes in, cubic
 * millimetres out (STL has no unit; millimetres is the convention every
 * slicer assumes, and what we say next to the number).
 *
 * Works for both kinds of STL: binary (80-byte header, a triangle count, 50
 * bytes per triangle) and ASCII ("solid … facet … vertex x y z"). The volume
 * is the sum of the signed tetrahedra each triangle makes with the origin, so
 * it is exact for a closed mesh and meaningless for an open one — a result
 * that is zero, negative-only noise or not a number comes back as null.
 */

const tetra = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) =>
  (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;

function binaryVolume(buf: ArrayBuffer): number | null {
  if (buf.byteLength < 84) return null;
  const view = new DataView(buf);
  const count = view.getUint32(80, true);
  if (count === 0 || 84 + count * 50 !== buf.byteLength) return null;
  let v = 0;
  for (let i = 0; i < count; i++) {
    const o = 84 + i * 50 + 12; // skip the normal
    const f = (k: number) => view.getFloat32(o + k * 4, true);
    v += tetra(f(0), f(1), f(2), f(3), f(4), f(5), f(6), f(7), f(8));
  }
  return v;
}

function asciiVolume(text: string): number | null {
  const nums = [...text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
  if (nums.length < 3 || nums.length % 3 !== 0) return null;
  let v = 0;
  for (let i = 0; i < nums.length; i += 3) {
    const [a, b, c] = [nums[i]!, nums[i + 1]!, nums[i + 2]!];
    v += tetra(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, c[0]!, c[1]!, c[2]!);
  }
  return v;
}

/** Cubic millimetres, or null when the bytes are not an STL we can measure. */
export function stlVolumeMm3(buf: ArrayBuffer): number | null {
  const raw = binaryVolume(buf) ?? asciiVolume(new TextDecoder().decode(buf));
  if (raw === null || !Number.isFinite(raw)) return null;
  const v = Math.abs(raw);
  return v >= 1 ? v : null;
}
