/**
 * The vertex and triangle rows of a 3MF model as text. The WebAssembly export kernel writes the
 * same rows (wasm/kromacut-wasm/src/zip_entry.rs), byte for byte.
 */

/** 3MF coordinates are written in millimeters with up to five decimals: this many units each. */
export const COORD_SCALE = 100000;

/** A run of rows: three coordinates in units per vertex, or three vertex indices per triangle. */
export type MeshRows =
    | { kind: 'vertices'; values: Float64Array }
    | { kind: 'triangles'; values: Uint32Array };

const formatCoord = (units: number) => (units / COORD_SCALE).toString();

export function meshRowsXml({ kind, values }: MeshRows): string {
    const rows: string[] = [];
    for (let i = 0; i < values.length; i += 3) {
        rows.push(
            kind === 'vertices'
                ? `   <vertex x="${formatCoord(values[i])}" y="${formatCoord(values[i + 1])}" z="${formatCoord(values[i + 2])}" />\n`
                : `   <triangle v1="${values[i]}" v2="${values[i + 1]}" v3="${values[i + 2]}" />\n`
        );
    }
    return rows.join('');
}
