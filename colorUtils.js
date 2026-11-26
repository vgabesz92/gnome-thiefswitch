/**
 * Color space conversions, WCAG contrast and the palette object used for styling.
 * Colors are {r, g, b} objects with 0-255 channels unless noted otherwise.
 */

const WHITE = {r: 255, g: 255, b: 255};
const NEAR_BLACK = {r: 17, g: 17, b: 17};

export class ColorUtils {
    static rgbToHex(r, g, b) {
        const toHex = c => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    }

    /** RGB (0-255) to HSV (h: 0-360, s: 0-1, v: 0-1). */
    static rgbToHsv(r, g, b) {
        const rNorm = r / 255;
        const gNorm = g / 255;
        const bNorm = b / 255;

        const max = Math.max(rNorm, gNorm, bNorm);
        const min = Math.min(rNorm, gNorm, bNorm);
        const delta = max - min;

        let h = 0;
        const s = max === 0 ? 0 : delta / max;
        const v = max;

        if (delta !== 0) {
            if (max === rNorm)
                h = ((gNorm - bNorm) / delta) % 6;
            else if (max === gNorm)
                h = (bNorm - rNorm) / delta + 2;
            else
                h = (rNorm - gNorm) / delta + 4;
            h *= 60;
            if (h < 0)
                h += 360;
        }

        return {h, s, v};
    }

    /** HSV (h: 0-360, s: 0-1, v: 0-1) to RGB (0-255). */
    static hsvToRgb(h, s, v) {
        const c = v * s;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = v - c;

        let rNorm, gNorm, bNorm;
        if (h < 60)
            [rNorm, gNorm, bNorm] = [c, x, 0];
        else if (h < 120)
            [rNorm, gNorm, bNorm] = [x, c, 0];
        else if (h < 180)
            [rNorm, gNorm, bNorm] = [0, c, x];
        else if (h < 240)
            [rNorm, gNorm, bNorm] = [0, x, c];
        else if (h < 300)
            [rNorm, gNorm, bNorm] = [x, 0, c];
        else
            [rNorm, gNorm, bNorm] = [c, 0, x];

        return {
            r: Math.round((rNorm + m) * 255),
            g: Math.round((gNorm + m) * 255),
            b: Math.round((bNorm + m) * 255),
        };
    }

    /** WCAG 2.x relative luminance, 0.0-1.0. */
    static relativeLuminance({r, g, b}) {
        const [lr, lg, lb] = [r, g, b].map(c => {
            c /= 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return lr * 0.2126 + lg * 0.7152 + lb * 0.0722;
    }

    /** WCAG contrast ratio between two colors, 1-21. */
    static contrastRatio(a, b) {
        const la = this.relativeLuminance(a);
        const lb = this.relativeLuminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }

    /** White or near-black, whichever contrasts more with the background. */
    static readableTextColor(background) {
        return this.contrastRatio(WHITE, background) >= this.contrastRatio(NEAR_BLACK, background)
            ? WHITE
            : NEAR_BLACK;
    }

    /** Result of painting `top` with the given alpha over an opaque `bottom`. */
    static blend(top, bottom, alpha) {
        const mix = (t, u) => Math.round(t * alpha + u * (1 - alpha));
        return {r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b)};
    }

    static isAchromatic(r, g, b) {
        const {s, v} = this.rgbToHsv(r, g, b);
        const max = Math.max(r, g, b);
        const diff = max - Math.min(r, g, b);

        // near black, near white, or grey
        if (v < 0.18 || max < 38)
            return true;
        if (v > 0.88 && s < 0.12)
            return true;
        return s < 0.18 || diff < 26;
    }

    /**
     * Picks the brand color from a palette sorted by population. Icons often
     * have a large black, white or grey plate; a saturated color wins over it.
     */
    static selectBestDominantColor(palette) {
        if (!palette || palette.length === 0)
            return [80, 80, 80];

        const chromatic = [];
        palette.forEach((rgb, idx) => {
            if (!this.isAchromatic(...rgb)) {
                const hsv = this.rgbToHsv(...rgb);
                chromatic.push({rgb, score: hsv.s * 1.5 + hsv.v - idx * 0.15});
            }
        });

        if (chromatic.length > 0 &&
            (this.isAchromatic(...palette[0]) || chromatic.length >= 2)) {
            chromatic.sort((a, b) => b.score - a.score);
            return chromatic[0].rgb;
        }

        return palette[0];
    }

    /** Lifts dull or very dark colors so the tint stays visible. */
    static enhanceColor(r, g, b) {
        let {h, s, v} = this.rgbToHsv(r, g, b);

        if (s > 0.08 && s < 0.45)
            s = Math.min(1.0, s * 1.4);

        if (v < 0.35)
            v = 0.45;
        else if (v > 0.95 && s > 0.1)
            v = 0.90;

        return this.hsvToRgb(h, s, v);
    }

    /** Builds the styling palette from an extracted [r, g, b] triplet. */
    static generatePalette(rgbArray) {
        const [rawR, rawG, rawB] = rgbArray ?? [80, 80, 80];
        const base = this.enhanceColor(rawR, rawG, rawB);
        const {h, s, v} = this.rgbToHsv(base.r, base.g, base.b);
        const lighter = this.hsvToRgb(h, s * 0.75, Math.min(1.0, v * 1.25 + 0.1));
        const darker = this.hsvToRgb(h, s, v * 0.7);
        const rgba = (c, alpha) => `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;

        return {
            base,
            lighter,
            darker,
            hex: this.rgbToHex(base.r, base.g, base.b),
            textColor: this.rgbToHex(...Object.values(this.readableTextColor(base))),
            toRgba: (alpha = 1.0) => rgba(base, alpha),
            toLighterRgba: (alpha = 1.0) => rgba(lighter, alpha),
            toDarkerRgba: (alpha = 1.0) => rgba(darker, alpha),
        };
    }
}
