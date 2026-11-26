/**
 * Color extraction with Modified Median Cut Quantization (MMCQ), ported to
 * GJS from Color Thief (https://github.com/lokesh/color-thief,
 * Copyright (c) 2015 Lokesh Dhakar) and quantize
 * (https://github.com/lokesh/quantize, Copyright (c) 2014 Olivier Lesnicki).
 * Both are MIT licensed; see LICENSE.
 */

const SIGBITS = 5;
const RSHIFT = 8 - SIGBITS;
const HISTO_SIZE = 1 << (3 * SIGBITS);
const FRACT_BY_POPULATIONS = 0.75;

// Same pixel filter as Color Thief: mostly transparent and near-white
// pixels do not count.
const MIN_ALPHA = 125;
const WHITE_THRESHOLD = 250;

const colorIndex = (r, g, b) => (r << (2 * SIGBITS)) + (g << SIGBITS) + b;

/** Box in the 5-bit RGB cube, counting pixels from a shared histogram. */
class VBox {
    constructor(r1, r2, g1, g2, b1, b2, histo) {
        Object.assign(this, {r1, r2, g1, g2, b1, b2, histo});
        this._count = null;
    }

    copy() {
        return new VBox(this.r1, this.r2, this.g1, this.g2, this.b1, this.b2, this.histo);
    }

    volume() {
        return (this.r2 - this.r1 + 1) * (this.g2 - this.g1 + 1) * (this.b2 - this.b1 + 1);
    }

    count() {
        if (this._count === null) {
            this._count = 0;
            this._forEachCell((r, g, b, n) => {
                this._count += n;
            });
        }
        return this._count;
    }

    /** Average color of the pixels in the box, as 8-bit [r, g, b]. */
    avg() {
        const sums = [0, 0, 0];
        this._forEachCell((r, g, b, n) => {
            sums[0] += n * (r + 0.5);
            sums[1] += n * (g + 0.5);
            sums[2] += n * (b + 0.5);
        });
        return sums.map(sum => Math.round(sum * (1 << RSHIFT) / this.count()));
    }

    _forEachCell(callback) {
        for (let r = this.r1; r <= this.r2; r++) {
            for (let g = this.g1; g <= this.g2; g++) {
                for (let b = this.b1; b <= this.b2; b++)
                    callback(r, g, b, this.histo[colorIndex(r, g, b)]);
            }
        }
    }
}

/**
 * Cuts the box along `dim` near the median pixel, or returns null if all of
 * its pixels lie in one slice of that dimension.
 */
function splitAlong(vbox, dim) {
    const lo = vbox[`${dim}1`];
    const hi = vbox[`${dim}2`];

    // partial[i]: pixels in the slices lo..i
    const partial = [];
    let total = 0;
    for (let i = lo; i <= hi; i++) {
        const slice = vbox.copy();
        slice[`${dim}1`] = i;
        slice[`${dim}2`] = i;
        total += slice.count();
        partial[i] = total;
    }

    const first = partial.findIndex(sum => sum > 0);
    const last = partial.findIndex(sum => sum === total);
    if (first === last)
        return null;

    // As in quantize: from the median, cut halfway into the longer side.
    const median = partial.findIndex(sum => sum > total / 2);
    const left = median - lo;
    const right = hi - median;
    const target = left <= right
        ? Math.floor(median + right / 2)
        : Math.floor(median - 1 - left / 2);
    // Both halves keep at least one pixel.
    const cut = Math.max(first, Math.min(last - 1, target));

    const box1 = vbox.copy();
    const box2 = vbox.copy();
    box1[`${dim}2`] = cut;
    box2[`${dim}1`] = cut + 1;
    return [box1, box2];
}

/** Splits along the longest side that can be split; null for a single color. */
function splitBox(vbox) {
    if (vbox.count() < 2)
        return null;

    const dims = ['r', 'g', 'b'].sort(
        (a, b) => (vbox[`${b}2`] - vbox[`${b}1`]) - (vbox[`${a}2`] - vbox[`${a}1`]));
    for (const dim of dims) {
        const halves = splitAlong(vbox, dim);
        if (halves)
            return halves;
    }
    return null;
}

/** Splits the box with the highest `priority` until there are `target` boxes. */
function splitUntil(boxes, target, priority) {
    const queue = [...boxes];
    const unsplittable = [];
    while (queue.length > 0 && queue.length + unsplittable.length < target) {
        queue.sort((a, b) => priority(a) - priority(b));
        const box = queue.pop();
        const halves = splitBox(box);
        if (halves)
            queue.push(...halves);
        else
            unsplittable.push(box);
    }
    return [...queue, ...unsplittable];
}

/** Histogram box of the sampled pixels, or null if no pixel passes the filter. */
function histogramBox(pixbuf, step, skipWhite) {
    const pixels = pixbuf.get_pixels();
    const width = pixbuf.get_width();
    const height = pixbuf.get_height();
    const rowstride = pixbuf.get_rowstride();
    const channels = pixbuf.get_n_channels();
    const hasAlpha = pixbuf.get_has_alpha();

    const histo = new Uint32Array(HISTO_SIZE);
    const min = [31, 31, 31];
    const max = [0, 0, 0];
    let sampled = 0;

    for (let y = 0; y < height; y += step) {
        for (let x = 0; x < width; x += step) {
            const offset = y * rowstride + x * channels;
            if (hasAlpha && pixels[offset + 3] < MIN_ALPHA)
                continue;

            const rgb = [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
            if (skipWhite && rgb.every(c => c > WHITE_THRESHOLD))
                continue;

            const cell = rgb.map(c => c >> RSHIFT);
            histo[colorIndex(...cell)]++;
            for (let c = 0; c < 3; c++) {
                min[c] = Math.min(min[c], cell[c]);
                max[c] = Math.max(max[c], cell[c]);
            }
            sampled++;
        }
    }

    if (sampled === 0)
        return null;
    return new VBox(min[0], max[0], min[1], max[1], min[2], max[2], histo);
}

/**
 * Up to `colorCount` dominant colors of the pixbuf as [r, g, b] arrays, most
 * common first. Empty if the pixbuf has no opaque pixel. Every `step`th pixel
 * is sampled in both directions. An all-white icon keeps its white.
 */
export function paletteFromPixbuf(pixbuf, colorCount, step = 1) {
    const box = histogramBox(pixbuf, step, true) ?? histogramBox(pixbuf, step, false);
    if (!box)
        return [];

    // First by population, then by population times volume, so that large
    // sparse regions get their own color too.
    let boxes = splitUntil([box], Math.ceil(FRACT_BY_POPULATIONS * colorCount), b => b.count());
    boxes = splitUntil(boxes, colorCount, b => b.count() * b.volume());

    return boxes
        .sort((a, b) => b.count() - a.count())
        .map(b => b.avg());
}
