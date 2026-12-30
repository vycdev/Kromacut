import { MessageError } from './messageError.ts';

// Binary STL stores an 80-byte label, a little-endian count, then 50 bytes per face.
export const STL_TRIANGLE_BYTES = 50;

export function writeStlHeader(view: DataView, label: string, count: number) {
    if (count > 0xffffffff) throw new MessageError('messages:files.triangleLimit');
    for (let i = 0; i < label.length && i < 80; i++) view.setUint8(i, label.charCodeAt(i));
    view.setUint32(80, count, true);
}

export function writeStlTriangle(
    view: DataView,
    offset: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number
) {
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;
    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    // Most faces of a model are flat along an axis, and `hypot` is slow.
    const normalLength =
        nx === 0 && ny === 0
            ? Math.abs(nz)
            : nz === 0 && (nx === 0 || ny === 0)
              ? Math.abs(nx + ny)
              : Math.hypot(nx, ny, nz);

    if (normalLength > 0) {
        nx /= normalLength;
        ny /= normalLength;
        nz /= normalLength;
    }

    view.setFloat32(offset + 0, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    view.setFloat32(offset + 12, ax, true);
    view.setFloat32(offset + 16, ay, true);
    view.setFloat32(offset + 20, az, true);
    view.setFloat32(offset + 24, bx, true);
    view.setFloat32(offset + 28, by, true);
    view.setFloat32(offset + 32, bz, true);
    view.setFloat32(offset + 36, cx, true);
    view.setFloat32(offset + 40, cy, true);
    view.setFloat32(offset + 44, cz, true);
    view.setUint16(offset + 48, 0, true);
}
