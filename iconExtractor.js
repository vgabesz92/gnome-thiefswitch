/**
 * Resolves application icons and extracts a color palette from them.
 *
 * Lookup goes through the icon theme the caller passes (St.IconTheme inside
 * the Shell, Gtk.IconTheme in the preview); both follow the user's theme.
 * Icons the theme does not know are searched in the usual icon directories.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';

import {ColorThief} from './colorThief.js';
import {ColorUtils} from './colorUtils.js';

const CACHE_MAX_SIZE = 500;
const ICON_EXTRACT_SIZE = 64;

// Freedesktop fallback theme first, then the GNOME default.
const FALLBACK_THEMES = ['hicolor', 'Adwaita'];
const ICON_BASES = [
    `${GLib.get_user_data_dir()}/icons`,
    `${GLib.get_home_dir()}/.icons`,
    `${GLib.get_user_data_dir()}/flatpak/exports/share/icons`,
    '/var/lib/flatpak/exports/share/icons',
    '/var/lib/snapd/desktop/icons',
    '/usr/local/share/icons',
    '/usr/share/icons',
];
// Sized layouts (scalable/apps, 256x256/apps) and flat ones (apps).
const ICON_SUBDIRS = [
    'apps', 'scalable/apps', 'scalable', '512x512/apps', '256x256/apps',
    '128x128/apps', '64x64/apps', '48x48/apps', '32x32/apps', '',
];
const ICON_FORMATS = ['.svg', '.png', '.xpm'];

export class IconColorExtractor {
    /**
     * @param {object} iconThemes - at least one of them should be set
     * @param {object} [iconThemes.stIconTheme] - St.IconTheme (Shell)
     * @param {object} [iconThemes.gtkIconTheme] - Gtk.IconTheme (preview)
     */
    constructor({stIconTheme = null, gtkIconTheme = null} = {}) {
        this._cache = new Map();
        this._iconDirs = null;
        this._stIconTheme = stIconTheme;
        this._gtkIconTheme = gtkIconTheme;

        this._interfaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._themeChangedId = this._interfaceSettings.connect(
            'changed::icon-theme', () => this.clearCache());
    }

    destroy() {
        this._interfaceSettings.disconnect(this._themeChangedId);
        this._interfaceSettings = null;
        this.clearCache();
    }

    clearCache() {
        this._cache.clear();
        this._iconDirs = null;
    }

    /** Palette for a Shell.App or Gio.AppInfo; cached per application id. */
    getPaletteForApp(app) {
        const appId = app?.get_id() ?? 'unknown';
        if (this._cache.has(appId))
            return this._cache.get(appId);

        const rawColors = this.extractColors(app, 5);
        const palette = rawColors
            ? ColorUtils.generatePalette(ColorUtils.selectBestDominantColor(rawColors))
            : this._getFallbackPalette(appId);

        if (this._cache.size >= CACHE_MAX_SIZE)
            this._cache.delete(this._cache.keys().next().value);
        this._cache.set(appId, palette);

        return palette;
    }

    /** Raw MMCQ colors of the app icon, most dominant first, or null. */
    extractColors(app, count) {
        let pixbuf = app ? this._extractPixbuf(app) : null;
        if (!pixbuf)
            return null;

        if (pixbuf.get_width() > ICON_EXTRACT_SIZE || pixbuf.get_height() > ICON_EXTRACT_SIZE) {
            pixbuf = pixbuf.scale_simple(
                ICON_EXTRACT_SIZE, ICON_EXTRACT_SIZE, GdkPixbuf.InterpType.BILINEAR);
        }

        const colors = ColorThief.getPaletteFromPixbuf(pixbuf, count, 2);
        return colors?.length ? colors : null;
    }

    _extractPixbuf(app) {
        const gicon = app.get_icon();

        // Paths are resolved lazily: the directory search is the slow part.
        const candidates = [];
        if (gicon) {
            const themed = this._pixbufFromIconTheme(gicon);
            if (themed)
                return themed;

            if (gicon instanceof Gio.FileIcon)
                candidates.push(() => gicon.get_file().get_path());
            else if (gicon instanceof Gio.ThemedIcon)
                candidates.push(...gicon.get_names().map(name => () => this._findIconPath(name)));
        }
        // Last resort: an icon named after the desktop file.
        candidates.push(() => this._findIconPath(app.get_id()?.replace(/\.desktop$/, '')));

        for (const resolve of candidates) {
            const path = resolve();
            const pixbuf = path ? this._loadPixbuf(path) : null;
            if (pixbuf)
                return pixbuf;
        }
        return null;
    }

    _pixbufFromIconTheme(gicon) {
        if (this._gtkIconTheme) {
            // size, scale, Gtk.TextDirection.NONE, no lookup flags
            const paintable = this._gtkIconTheme.lookup_by_gicon(gicon, ICON_EXTRACT_SIZE, 1, 0, 0);
            const path = paintable?.get_file()?.get_path();
            if (path)
                return this._loadPixbuf(path);
        }

        if (this._stIconTheme) {
            const info = this._stIconTheme.lookup_by_gicon(gicon, ICON_EXTRACT_SIZE, 0);
            if (info) {
                try {
                    return info.load_icon();
                } catch (e) {
                    console.warn(`ThiefSwitch: cannot load icon ${info.get_filename()}: ${e.message}`);
                }
            }
        }

        return null;
    }

    _loadPixbuf(path) {
        try {
            return GdkPixbuf.Pixbuf.new_from_file_at_scale(
                path, ICON_EXTRACT_SIZE, ICON_EXTRACT_SIZE, true);
        } catch (e) {
            console.warn(`ThiefSwitch: cannot load icon ${path}: ${e.message}`);
            return null;
        }
    }

    /** Existing icon directories, active theme first. Built once per theme. */
    _getIconDirs() {
        if (!this._iconDirs) {
            const activeTheme = this._interfaceSettings.get_string('icon-theme');
            const themes = [...new Set([activeTheme, ...FALLBACK_THEMES].filter(Boolean))];
            this._iconDirs = [];
            for (const theme of themes) {
                for (const base of ICON_BASES) {
                    for (const subdir of ICON_SUBDIRS) {
                        const dir = subdir ? `${base}/${theme}/${subdir}` : `${base}/${theme}`;
                        if (GLib.file_test(dir, GLib.FileTest.IS_DIR))
                            this._iconDirs.push(dir);
                    }
                }
            }
            this._iconDirs.push('/usr/share/pixmaps');
        }
        return this._iconDirs;
    }

    _findIconPath(iconName) {
        if (!iconName)
            return null;
        if (GLib.path_is_absolute(iconName))
            return GLib.file_test(iconName, GLib.FileTest.EXISTS) ? iconName : null;

        const cleanName = iconName.replace(/-symbolic$/, '');
        // Reverse-DNS ids (org.gnome.Nautilus) are often installed as "nautilus".
        const shortName = cleanName.split('.').pop();
        const names = [...new Set([cleanName, shortName, shortName.toLowerCase()])];

        for (const dir of this._getIconDirs()) {
            for (const name of names) {
                for (const ext of ICON_FORMATS) {
                    const path = `${dir}/${name}${ext}`;
                    if (GLib.file_test(path, GLib.FileTest.EXISTS))
                        return path;
                }
            }
        }
        return null;
    }

    /** Stable color per application id for icons that cannot be read. */
    _getFallbackPalette(seed) {
        let hash = 0;
        for (const ch of String(seed))
            hash = ch.charCodeAt(0) + ((hash << 5) - hash);

        const rgb = ColorUtils.hsvToRgb(Math.abs(hash) % 360, 0.65, 0.75);
        return ColorUtils.generatePalette([rgb.r, rgb.g, rgb.b]);
    }
}
