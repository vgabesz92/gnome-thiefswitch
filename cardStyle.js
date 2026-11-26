/**
 * Card metrics, colors and CSS declarations shared by the Shell switchers
 * (St CSS) and the GTK preview window. The declarations used here mean the
 * same in both dialects. All lengths are logical pixels.
 */

import {ColorUtils} from './colorUtils.js';

const SETTINGS_KEYS = {
    colorMode: 'color-mode',
    containerGlow: 'container-glow',
    containerGlowSize: 'container-glow-size',
    containerBgOpacity: 'container-bg-opacity',
    containerBorderWidth: 'container-border-width',
    containerBorderRadius: 'container-border-radius',
    containerPadding: 'container-padding',
    cardWidth: 'card-width',
    cardHeight: 'card-height',
    activeCardGlow: 'active-card-glow',
    activeCardGlowSize: 'active-card-glow-size',
    activeCardOpacity: 'active-card-opacity',
    cardBorderRadius: 'card-border-radius',
    tintUnselected: 'tint-unselected-cards',
    unselectedOpacity: 'unselected-card-opacity',
    iconSpacing: 'icon-spacing',
    iconSize: 'icon-size',
    firstChangeWindow: 'first-change-window',
    currentWorkspaceOnly: 'current-workspace-only',
};

/**
 * Default background of the popup. Translucent popups are treated as if they
 * were drawn over this color when contrast is calculated.
 */
export const NEUTRAL_BG = {r: 22, g: 22, b: 26};
const NEUTRAL_BG_CSS = 'rgba(22, 22, 26, 0.85)';
const UNTINTED_CARD = {color: {r: 255, g: 255, b: 255}, alpha: 0.05};

/** Snapshot of the extension settings as a plain object. */
export function readConfig(settings) {
    const cfg = {};
    for (const [prop, key] of Object.entries(SETTINGS_KEYS))
        cfg[prop] = settings.get_value(key).deepUnpack();
    return cfg;
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Label size: 8 pt at 60 px cards, 11 pt at 110 px, 13 pt from 220 px. */
function labelFontSize(cardWidth, cardHeight) {
    const ref = Math.min(cardWidth, Math.round(cardHeight * 1.05));
    const pt = ref <= 110
        ? 8 + (clamp(ref, 60, 110) - 60) * (3 / 50)
        : 11 + (clamp(ref, 110, 220) - 110) * (2 / 110);
    return Math.round(pt * 10) / 10;
}

/** Paddings, label size and icon size that fit the configured card. */
export function cardMetrics(cfg) {
    const {cardWidth, cardHeight} = cfg;
    const padH = clamp(Math.round(cardWidth * 0.09), 4, 18);
    const padV = clamp(Math.round(cardHeight * 0.075), 4, 14);
    const fontSize = labelFontSize(cardWidth, cardHeight);

    let marginTop = 4;
    if (cardHeight <= 70)
        marginTop = 1;
    else if (cardHeight <= 90)
        marginTop = 2;
    else if (cardHeight <= 100)
        marginTop = 3;

    let marginBottom = 2;
    if (cardHeight <= 80)
        marginBottom = 0;
    else if (cardHeight <= 100)
        marginBottom = 1;

    let labelPadH = 4;
    if (cardWidth <= 75)
        labelPadH = 1;
    else if (cardWidth <= 95)
        labelPadH = 2;

    const labelHeight = Math.round(fontSize * 1.35) + marginTop + marginBottom;
    const iconSize = Math.max(22, Math.min(
        cfg.iconSize, cardWidth - 2 * padH, cardHeight - 2 * padV - labelHeight));

    return {padH, padV, fontSize, marginTop, marginBottom, labelPadH, iconSize};
}

const tintsContainer = cfg => cfg.colorMode !== 'card-only';
const tintsActiveCard = cfg => cfg.colorMode !== 'container-only';

/** Approximate opaque color of the popup while `palette` is selected. */
export function containerColor(cfg, palette) {
    if (!palette || !tintsContainer(cfg))
        return NEUTRAL_BG;
    return ColorUtils.blend(palette.darker, NEUTRAL_BG, cfg.containerBgOpacity);
}

/** Approximate opaque color of a card drawn over `underlay`. */
export function cardColor(cfg, palette, active, underlay) {
    if (active && palette && tintsActiveCard(cfg))
        return ColorUtils.blend(palette.base, underlay, cfg.activeCardOpacity);
    if (cfg.tintUnselected && palette)
        return ColorUtils.blend(palette.base, underlay, cfg.unselectedOpacity);
    return ColorUtils.blend(UNTINTED_CARD.color, underlay, UNTINTED_CARD.alpha);
}

/** Label declarations with a text color readable on `background`. */
export function labelDeclarations(metrics, background) {
    const text = ColorUtils.readableTextColor(background);
    const isLight = text.r > 128;
    let shadow = 'none';
    if (isLight) {
        shadow = metrics.fontSize <= 9.5
            ? '0 1px 3px rgba(0, 0, 0, 0.9)'
            : '0 2px 4px rgba(0, 0, 0, 0.85)';
    }

    return `color: ${ColorUtils.rgbToHex(text.r, text.g, text.b)}; ` +
        `font-size: ${metrics.fontSize}pt; ` +
        `margin-top: ${metrics.marginTop}px; margin-bottom: ${metrics.marginBottom}px; ` +
        `padding-left: ${metrics.labelPadH}px; padding-right: ${metrics.labelPadH}px; ` +
        `text-shadow: ${shadow};`;
}

/** Popup background, border and glow; `palette` is null before the first selection. */
export function containerDeclarations(cfg, palette, bottomPadding = cfg.containerPadding) {
    const pad = cfg.containerPadding;
    let background = NEUTRAL_BG_CSS;
    let border = 'rgba(255, 255, 255, 0.15)';
    let shadow = '0 10px 30px rgba(0, 0, 0, 0.6)';

    if (palette && tintsContainer(cfg)) {
        background = palette.toDarkerRgba(cfg.containerBgOpacity);
        border = palette.toLighterRgba(0.85);
        shadow = cfg.containerGlow && cfg.containerGlowSize > 0
            ? `0 10px ${cfg.containerGlowSize}px ${palette.toRgba(0.5)}`
            : '0 8px 30px rgba(0, 0, 0, 0.65)';
    }

    return `padding: ${pad}px ${pad}px ${bottomPadding}px ${pad}px; ` +
        `background-color: ${background}; ` +
        `border: ${cfg.containerBorderWidth}px solid ${border}; ` +
        `border-radius: ${cfg.containerBorderRadius}px; ` +
        `box-shadow: ${shadow};`;
}

/** Card background, border and glow for the selected or an unselected card. */
export function cardDeclarations(cfg, metrics, palette, active) {
    let background = `rgba(255, 255, 255, ${UNTINTED_CARD.alpha})`;
    let border = 'transparent';
    let shadow = 'none';

    if (active && palette && tintsActiveCard(cfg)) {
        background = palette.toRgba(cfg.activeCardOpacity);
        border = palette.toLighterRgba(0.95);
        shadow = cfg.activeCardGlow && cfg.activeCardGlowSize > 0
            ? `0 0 ${cfg.activeCardGlowSize}px ${palette.toRgba(0.85)}`
            : '0 4px 12px rgba(0, 0, 0, 0.4)';
    } else if (cfg.tintUnselected && palette) {
        background = palette.toRgba(cfg.unselectedOpacity);
        border = palette.toRgba(Math.min(1, cfg.unselectedOpacity + 0.1));
    }

    return `padding: ${metrics.padV}px ${metrics.padH}px; ` +
        `background-color: ${background}; background-image: none; ` +
        `border: 2px solid ${border}; ` +
        `border-radius: ${cfg.cardBorderRadius}px; ` +
        `box-shadow: ${shadow};`;
}
