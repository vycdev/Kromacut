/** Rows read at once: a whole double-resolution picture would be hundreds of megabytes. */
const STRIP_ROWS = 256;
/** Empty space kept around the content, as part of its longer side. */
const MARGIN = 0.04;

export interface PictureBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The smallest box around every pixel that is not fully transparent; null when all are. */
export function contentBox(
    width: number,
    height: number,
    readRows: (y: number, rows: number) => Uint8ClampedArray
): PictureBox | null {
    let left = width;
    let right = -1;
    let top = -1;
    let bottom = -1;
    for (let y0 = 0; y0 < height; y0 += STRIP_ROWS) {
        const rows = Math.min(STRIP_ROWS, height - y0);
        const pixels = readRows(y0, rows);
        for (let row = 0; row < rows; row++) {
            const alpha = row * width * 4 + 3;
            let first = 0;
            while (first < width && pixels[alpha + first * 4] === 0) first++;
            if (first === width) continue;
            let last = width - 1;
            while (pixels[alpha + last * 4] === 0) last--;
            left = Math.min(left, first);
            right = Math.max(right, last);
            if (top < 0) top = y0 + row;
            bottom = y0 + row;
        }
    }
    return right < 0
        ? null
        : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * The part of the picture to keep: its content with an even margin, which may reach past the
 * picture. A side where the view cuts the content off gets none, so the cut stays at the edge.
 */
export function framedBox(content: PictureBox, width: number, height: number): PictureBox {
    const margin = Math.round(Math.max(content.width, content.height) * MARGIN);
    const right = content.x + content.width;
    const bottom = content.y + content.height;
    const x = content.x > 0 ? content.x - margin : 0;
    const y = content.y > 0 ? content.y - margin : 0;
    return {
        x,
        y,
        width: (right < width ? right + margin : width) - x,
        height: (bottom < height ? bottom + margin : height) - y,
    };
}

/** Cuts the empty space around what a transparent picture shows. */
export function trimPicture(picture: HTMLCanvasElement): HTMLCanvasElement {
    const context = picture.getContext('2d');
    const content =
        context &&
        contentBox(
            picture.width,
            picture.height,
            (y, rows) => context.getImageData(0, y, picture.width, rows).data
        );
    if (!content) return picture;
    const box = framedBox(content, picture.width, picture.height);
    const trimmed = document.createElement('canvas');
    trimmed.width = box.width;
    trimmed.height = box.height;
    const target = trimmed.getContext('2d');
    if (!target) return picture;
    target.drawImage(picture, -box.x, -box.y);
    return trimmed;
}
