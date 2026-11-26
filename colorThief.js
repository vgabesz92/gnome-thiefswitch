/**
 * Color extraction with Modified Median Cut Quantization (MMCQ), ported to
 * GJS from Color Thief (https://github.com/lokesh/color-thief,
 * Copyright (c) 2015 Lokesh Dhakar) and quantize
 * (https://github.com/lokesh/quantize, Copyright (c) 2014 Olivier Lesnicki).
 * Both are MIT licensed; see LICENSE.
 */

const SIGBITS = 5;
const RSHIFT = 8 - SIGBITS;
const MAX_ITERATIONS = 1000;
const FRACT_BY_POPULATIONS = 0.75;
const HISTO_SIZE = 1 << (3 * SIGBITS); // 32768

function getColorIndex(r, g, b) {
    return (r << (2 * SIGBITS)) + (g << SIGBITS) + b;
}

/**
 * 3D Color Volume Bounding Box
 */
class VBox {
    constructor(r1, r2, g1, g2, b1, b2, histo) {
        this.r1 = r1;
        this.r2 = r2;
        this.g1 = g1;
        this.g2 = g2;
        this.b1 = b1;
        this.b2 = b2;
        this.histo = histo;
        this._volume = undefined;
        this._count = undefined;
        this._avg = undefined;
    }

    volume(force = false) {
        if (this._volume === undefined || force) {
            this._volume = (this.r2 - this.r1 + 1) * (this.g2 - this.g1 + 1) * (this.b2 - this.b1 + 1);
        }
        return this._volume;
    }

    count(force = false) {
        if (this._count === undefined || force) {
            let npix = 0;
            for (let i = this.r1; i <= this.r2; i++) {
                for (let j = this.g1; j <= this.g2; j++) {
                    for (let k = this.b1; k <= this.b2; k++) {
                        npix += this.histo[getColorIndex(i, j, k)] || 0;
                    }
                }
            }
            this._count = npix;
        }
        return this._count;
    }

    copy() {
        return new VBox(this.r1, this.r2, this.g1, this.g2, this.b1, this.b2, this.histo);
    }

    avg(force = false) {
        if (this._avg === undefined || force) {
            const mult = 1 << RSHIFT;
            if (this.r1 === this.r2 && this.g1 === this.g2 && this.b1 === this.b2) {
                this._avg = [
                    this.r1 << RSHIFT,
                    this.g1 << RSHIFT,
                    this.b1 << RSHIFT
                ];
            } else {
                let ntot = 0;
                let rsum = 0;
                let gsum = 0;
                let bsum = 0;

                for (let i = this.r1; i <= this.r2; i++) {
                    for (let j = this.g1; j <= this.g2; j++) {
                        for (let k = this.b1; k <= this.b2; k++) {
                            const hval = this.histo[getColorIndex(i, j, k)] || 0;
                            ntot += hval;
                            rsum += hval * (i + 0.5) * mult;
                            gsum += hval * (j + 0.5) * mult;
                            bsum += hval * (k + 0.5) * mult;
                        }
                    }
                }

                if (ntot) {
                    this._avg = [
                        Math.round(rsum / ntot),
                        Math.round(gsum / ntot),
                        Math.round(bsum / ntot)
                    ];
                } else {
                    this._avg = [
                        Math.round((mult * (this.r1 + this.r2 + 1)) / 2),
                        Math.round((mult * (this.g1 + this.g2 + 1)) / 2),
                        Math.round((mult * (this.b1 + this.b2 + 1)) / 2)
                    ];
                }
            }
        }
        return this._avg;
    }
}

/**
 * Priority Queue for sorting VBoxes
 */
class PQueue {
    constructor(comparator) {
        this.comparator = comparator;
        this.contents = [];
        this.sorted = false;
    }

    sort() {
        this.contents.sort(this.comparator);
        this.sorted = true;
    }

    push(item) {
        this.contents.push(item);
        this.sorted = false;
    }

    peek(index) {
        if (!this.sorted) this.sort();
        return this.contents[index ?? this.contents.length - 1];
    }

    pop() {
        if (!this.sorted) this.sort();
        return this.contents.pop();
    }

    size() {
        return this.contents.length;
    }
}

function medianCutApply(histo, vbox) {
    if (!vbox.count()) return undefined;
    if (vbox.count() === 1) return [vbox.copy(), null];

    const rw = vbox.r2 - vbox.r1 + 1;
    const gw = vbox.g2 - vbox.g1 + 1;
    const bw = vbox.b2 - vbox.b1 + 1;
    const maxw = Math.max(rw, gw, bw);

    let total = 0;
    const partialsum = [];
    const lookaheadsum = [];

    if (maxw === rw) {
        for (let i = vbox.r1; i <= vbox.r2; i++) {
            let sum = 0;
            for (let j = vbox.g1; j <= vbox.g2; j++) {
                for (let k = vbox.b1; k <= vbox.b2; k++) {
                    sum += histo[getColorIndex(i, j, k)] || 0;
                }
            }
            total += sum;
            partialsum[i] = total;
        }
    } else if (maxw === gw) {
        for (let i = vbox.g1; i <= vbox.g2; i++) {
            let sum = 0;
            for (let j = vbox.r1; j <= vbox.r2; j++) {
                for (let k = vbox.b1; k <= vbox.b2; k++) {
                    sum += histo[getColorIndex(j, i, k)] || 0;
                }
            }
            total += sum;
            partialsum[i] = total;
        }
    } else {
        for (let i = vbox.b1; i <= vbox.b2; i++) {
            let sum = 0;
            for (let j = vbox.r1; j <= vbox.r2; j++) {
                for (let k = vbox.g1; k <= vbox.g2; k++) {
                    sum += histo[getColorIndex(j, k, i)] || 0;
                }
            }
            total += sum;
            partialsum[i] = total;
        }
    }

    partialsum.forEach((d, i) => {
        lookaheadsum[i] = total - d;
    });

    function doCut(color) {
        const dim1 = color + '1';
        const dim2 = color + '2';

        for (let i = vbox[dim1]; i <= vbox[dim2]; i++) {
            if (partialsum[i] > total / 2) {
                const vbox1 = vbox.copy();
                const vbox2 = vbox.copy();
                const left = i - vbox[dim1];
                const right = vbox[dim2] - i;

                let d2;
                if (left <= right) {
                    d2 = Math.min(vbox[dim2] - 1, Math.floor(i + right / 2));
                } else {
                    d2 = Math.max(vbox[dim1], Math.floor(i - 1 - left / 2));
                }

                while (!partialsum[d2]) d2++;
                let count2 = lookaheadsum[d2];
                while (!count2 && partialsum[d2 - 1]) count2 = lookaheadsum[--d2];

                vbox1[dim2] = d2;
                vbox2[dim1] = vbox1[dim2] + 1;

                return [vbox1, vbox2];
            }
        }
        return undefined;
    }

    if (maxw === rw) return doCut('r');
    if (maxw === gw) return doCut('g');
    return doCut('b');
}

function iterate(pq, target, histo) {
    let ncolors = pq.size();
    let niters = 0;

    while (niters < MAX_ITERATIONS) {
        if (ncolors >= target) return;
        niters++;

        const vbox = pq.pop();
        if (!vbox.count()) {
            pq.push(vbox);
            continue;
        }

        const result = medianCutApply(histo, vbox);
        if (!result || !result[0]) return;

        pq.push(result[0]);
        if (result[1]) {
            pq.push(result[1]);
            ncolors++;
        }
    }
}

function quantize(pixels, maxColors) {
    if (!pixels.length || maxColors < 2 || maxColors > 256) return [];

    const histo = new Uint32Array(HISTO_SIZE);
    let rmin = 1000000;
    let rmax = 0;
    let gmin = 1000000;
    let gmax = 0;
    let bmin = 1000000;
    let bmax = 0;

    for (const pixel of pixels) {
        const rval = pixel[0] >> RSHIFT;
        const gval = pixel[1] >> RSHIFT;
        const bval = pixel[2] >> RSHIFT;

        histo[getColorIndex(rval, gval, bval)]++;

        if (rval < rmin) rmin = rval;
        else if (rval > rmax) rmax = rval;

        if (gval < gmin) gmin = gval;
        else if (gval > gmax) gmax = gval;

        if (bval < bmin) bmin = bval;
        else if (bval > bmax) bmax = bval;
    }

    const vbox = new VBox(rmin, rmax, gmin, gmax, bmin, bmax, histo);
    const pq = new PQueue((a, b) => a.count() - b.count());
    pq.push(vbox);

    // Phase 1: split by population
    iterate(pq, FRACT_BY_POPULATIONS * maxColors, histo);

    // Phase 2: re-sort by count * volume, continue splitting
    const pq2 = new PQueue((a, b) => a.count() * a.volume() - b.count() * b.volume());
    while (pq.size()) {
        pq2.push(pq.pop());
    }
    iterate(pq2, maxColors, histo);

    // Collect result
    const results = [];
    while (pq2.size()) {
        const box = pq2.pop();
        results.push({
            color: box.avg(),
            population: box.count()
        });
    }

    // Sort by population descending so most dominant color comes first
    results.sort((a, b) => b.population - a.population);
    return results;
}

export class ColorThief {
    /**
     * Extracts an array of filtered RGB pixel triplets from raw pixel bytes.
     * Pixels that are mostly transparent or near white are omitted (ColorThief standard).
     */
    static createPixelArray(pixels, width, height, rowstride, nChannels, hasAlpha, quality = 4) {
        const pixelArray = [];
        const q = Math.max(1, Math.floor(quality));

        for (let y = 0; y < height; y += q) {
            for (let x = 0; x < width; x += q) {
                const offset = y * rowstride + x * nChannels;
                const r = pixels[offset];
                const g = pixels[offset + 1];
                const b = pixels[offset + 2];
                const a = hasAlpha ? pixels[offset + 3] : 255;

                // ColorThief standard filter:
                // Skip if alpha is less than 125, or if pixel is almost white (r>250 && g>250 && b>250)
                if (a >= 125 && !(r > 250 && g > 250 && b > 250)) {
                    pixelArray.push([r, g, b]);
                }
            }
        }

        // If all pixels were filtered out (e.g. all white icon), fall back without the white filter
        if (pixelArray.length === 0) {
            for (let y = 0; y < height; y += q) {
                for (let x = 0; x < width; x += q) {
                    const offset = y * rowstride + x * nChannels;
                    const a = hasAlpha ? pixels[offset + 3] : 255;
                    if (a >= 125) {
                        pixelArray.push([pixels[offset], pixels[offset + 1], pixels[offset + 2]]);
                    }
                }
            }
        }

        return pixelArray;
    }

    /**
     * Extract a palette of colors from a GdkPixbuf
     * @param {GdkPixbuf.Pixbuf} pixbuf
     * @param {number} [colorCount=5] number of colors to extract
     * @param {number} [quality=4] sampling step
     * @returns {Array<[number, number, number]>|null} array of [r, g, b]
     */
    static getPaletteFromPixbuf(pixbuf, colorCount = 5, quality = 4) {
        if (!pixbuf) return null;

        const pixels = pixbuf.get_pixels();
        const width = pixbuf.get_width();
        const height = pixbuf.get_height();
        const rowstride = pixbuf.get_rowstride();
        const nChannels = pixbuf.get_n_channels();
        const hasAlpha = pixbuf.get_has_alpha();

        const pixelArray = this.createPixelArray(pixels, width, height, rowstride, nChannels, hasAlpha, quality);
        if (pixelArray.length === 0) return null;

        const cmap = quantize(pixelArray, Math.max(2, Math.min(colorCount, 20)));
        if (!cmap || cmap.length === 0) return null;

        return cmap.map(item => item.color);
    }
}
