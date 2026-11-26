#!/usr/bin/env -S gjs -m
/**
 * ThiefSwitch preview: a GTK window that renders the switcher styling with
 * the installed applications, without logging out or installing.
 *   gjs -m preview.js
 * Settings come from the schema in ./schemas (run glib-compile-schemas schemas).
 */

import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import System from 'system';

import {ColorUtils} from './colorUtils.js';
import {IconColorExtractor} from './iconExtractor.js';
import {
    readConfig, cardMetrics, containerColor, cardColor,
    labelDeclarations, containerDeclarations, cardDeclarations,
} from './cardStyle.js';

const SCHEMA_ID = 'org.gnome.shell.extensions.thiefswitch';
const CANDIDATE_APPS = [
    'firefox', 'discord', 'org.gnome.Terminal', 'org.gnome.Nautilus',
    'dev.zed.Zed', 'dev.warp.Warp', 'org.gnome.SystemMonitor',
    'org.gnome.Settings', 'obsidian', 'io.github.ilya_zlobintsev.LACT',
];
const MAX_APPS = 8;
const DEFAULT_CARD_SIZE = 110;

function loadSettings() {
    const scriptDir = GLib.path_get_dirname(System.programInvocationName);
    const schemaDir = GLib.build_filenamev([scriptDir, 'schemas']);
    const source = Gio.SettingsSchemaSource.new_from_directory(
        schemaDir, Gio.SettingsSchemaSource.get_default(), false);
    const schema = source.lookup(SCHEMA_ID, false);
    if (!schema)
        throw new Error(`${SCHEMA_ID} not found in ${schemaDir}; run: glib-compile-schemas schemas`);
    return new Gio.Settings({settings_schema: schema});
}

const ThiefSwitchPreviewApp = GObject.registerClass(
class ThiefSwitchPreviewApp extends Adw.Application {
    _init() {
        super._init({application_id: 'io.github.vgabesz92.ThiefSwitch.Preview'});
    }

    vfunc_activate() {
        const display = Gdk.Display.get_default();
        this._extractor = new IconColorExtractor({gtkIconTheme: Gtk.IconTheme.get_for_display(display)});
        this._cfg = readConfig(loadSettings());
        this._apps = this._loadApplications();
        this._selectedIndex = 0;

        this._buildUI();
        this._updateSelection(0);
    }

    _loadApplications() {
        const infos = CANDIDATE_APPS
            .map(name => GioUnix.DesktopAppInfo.new(`${name}.desktop`) ?? GioUnix.DesktopAppInfo.new(name))
            .filter(Boolean);
        for (const info of Gio.AppInfo.get_all()) {
            if (infos.length >= MAX_APPS)
                break;
            if (info.should_show())
                infos.push(info);
        }

        const seen = new Set();
        return infos
            .filter(info => !seen.has(info.get_id()) && seen.add(info.get_id()))
            .map(info => ({
                id: info.get_id(),
                name: info.get_display_name(),
                icon: info.get_icon(),
                palette: this._extractor.getPaletteForApp(info),
                rawColors: this._extractor.extractColors(info, 5) ?? [],
            }));
    }

    _buildUI() {
        this._window = new Adw.ApplicationWindow({
            application: this,
            title: 'ThiefSwitch – előnézet',
            default_width: 1150,
            default_height: 640,
        });

        this._cssProvider = new Gtk.CssProvider();
        Gtk.StyleContext.add_provider_for_display(
            Gdk.Display.get_default(), this._cssProvider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

        const mainBox = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 24});
        this._window.set_content(mainBox);
        mainBox.append(new Adw.HeaderBar());

        this._helpLabel = new Gtk.Label({use_markup: true, margin_top: 8});
        mainBox.append(this._helpLabel);

        const scroller = new Gtk.ScrolledWindow({
            hscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
            vscrollbar_policy: Gtk.PolicyType.NEVER,
            propagate_natural_width: true,
            propagate_natural_height: true,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
            vexpand: true,
        });
        mainBox.append(scroller);

        this._switcherContainer = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: this._cfg.iconSpacing,
            css_classes: ['thief-preview-container'],
        });
        scroller.set_child(this._switcherContainer);

        this._cards = this._apps.map((app, index) => {
            const button = new Gtk.Button({css_classes: ['thief-preview-card', `thief-card-${index}`]});
            const content = new Gtk.Box({
                orientation: Gtk.Orientation.VERTICAL,
                halign: Gtk.Align.CENTER,
                valign: Gtk.Align.CENTER,
            });
            const image = app.icon
                ? Gtk.Image.new_from_gicon(app.icon)
                : Gtk.Image.new_from_icon_name('application-x-executable');
            const label = new Gtk.Label({label: app.name, css_classes: [`thief-card-label-${index}`]});
            content.append(image);
            content.append(label);
            button.set_child(content);
            button.connect('clicked', () => this._updateSelection(index));
            this._switcherContainer.append(button);
            return {button, image};
        });

        this._buildInspector(mainBox);

        const keys = new Gtk.EventControllerKey();
        keys.connect('key-pressed', (_controller, keyval, _keycode, state) =>
            this._onKeyPressed(keyval, state));
        this._window.add_controller(keys);

        this._window.present();
    }

    _buildInspector(parent) {
        const inspector = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 12,
            margin_start: 32,
            margin_end: 32,
            margin_bottom: 24,
            css_classes: ['inspector-panel'],
        });
        parent.append(inspector);

        const details = new Gtk.Box({spacing: 16, halign: Gtk.Align.CENTER});
        inspector.append(details);
        this._appNameLabel = new Gtk.Label({use_markup: true});
        details.append(this._appNameLabel);
        this._colorBadge = new Gtk.Label({css_classes: ['color-badge']});
        details.append(this._colorBadge);

        const swatchBox = new Gtk.Box({spacing: 8, halign: Gtk.Align.CENTER});
        inspector.append(swatchBox);
        this._swatches = Array.from({length: 5}, (_, i) => {
            const swatch = new Gtk.Box({
                width_request: 56,
                height_request: 28,
                css_classes: ['palette-swatch', `palette-swatch-${i}`],
            });
            swatchBox.append(swatch);
            return swatch;
        });
    }

    _onKeyPressed(keyval, state) {
        const count = this._apps.length;
        const shift = (state & Gdk.ModifierType.SHIFT_MASK) !== 0;
        const resize = delta => {
            this._cfg.cardWidth = Math.max(60, Math.min(300, this._cfg.cardWidth + delta));
            this._cfg.cardHeight = Math.max(60, Math.min(300, this._cfg.cardHeight + delta));
        };

        switch (keyval) {
        case Gdk.KEY_Tab:
        case Gdk.KEY_ISO_Left_Tab:
            this._updateSelection((this._selectedIndex + (shift ? count - 1 : 1)) % count);
            return true;
        case Gdk.KEY_Right:
        case Gdk.KEY_Down:
            this._updateSelection((this._selectedIndex + 1) % count);
            return true;
        case Gdk.KEY_Left:
        case Gdk.KEY_Up:
            this._updateSelection((this._selectedIndex + count - 1) % count);
            return true;
        case Gdk.KEY_Escape:
        case Gdk.KEY_q:
            this._window.close();
            return true;
        case Gdk.KEY_minus:
            resize(-10);
            break;
        case Gdk.KEY_plus:
        case Gdk.KEY_equal:
            resize(10);
            break;
        case Gdk.KEY_0:
            this._cfg.cardWidth = DEFAULT_CARD_SIZE;
            this._cfg.cardHeight = DEFAULT_CARD_SIZE;
            break;
        default:
            if (keyval >= Gdk.KEY_1 && keyval <= Gdk.KEY_9 && keyval - Gdk.KEY_1 < count) {
                this._updateSelection(keyval - Gdk.KEY_1);
                return true;
            }
            return false;
        }

        this._updateSelection(this._selectedIndex);
        return true;
    }

    _updateSelection(index) {
        const app = this._apps[index];
        if (!app)
            return;
        this._selectedIndex = index;

        const cfg = this._cfg;
        const metrics = cardMetrics(cfg);
        const palette = app.palette;
        const underlay = containerColor(cfg, palette);

        for (const {button, image} of this._cards) {
            button.set_size_request(cfg.cardWidth, cfg.cardHeight);
            image.set_pixel_size(metrics.iconSize);
        }

        this._helpLabel.set_markup(
            '<b>Tab</b>: váltás · <b>−</b> és <b>+</b>: kártyaméret · <b>0</b>: alapméret · ' +
            `kártya: ${cfg.cardWidth} × ${cfg.cardHeight} px, felirat: ${metrics.fontSize} pt, ` +
            `ikon: ${metrics.iconSize} px`);
        this._appNameLabel.set_markup(
            `Kijelölve: <b>${GLib.markup_escape_text(app.name, -1)}</b> ` +
            `<span foreground="#888888">(${GLib.markup_escape_text(app.id, -1)})</span>`);
        this._colorBadge.set_text(palette.hex);

        let css = `
            window { background-color: #121214; }
            .thief-preview-container { ${containerDeclarations(cfg, palette)} transition: all 220ms ease-out; }
            .thief-preview-card { min-width: ${cfg.cardWidth}px; min-height: ${cfg.cardHeight}px; transition: all 180ms ease-out; }
            .inspector-panel {
                padding: 16px 24px;
                background-color: rgba(255, 255, 255, 0.04);
                border: 1px solid rgba(255, 255, 255, 0.08);
                border-radius: 16px;
            }
            .color-badge {
                padding: 4px 12px;
                border-radius: 8px;
                background-color: ${palette.hex};
                color: ${palette.textColor};
                font-weight: bold;
                font-family: monospace;
            }
        `;

        this._apps.forEach((a, i) => {
            const active = i === index;
            const background = cardColor(cfg, a.palette, active, underlay);
            css += `.thief-card-${i} { ${cardDeclarations(cfg, metrics, a.palette, active)} }\n`;
            css += `.thief-card-label-${i} { font-weight: 600; ${labelDeclarations(metrics, background)} }\n`;
        });

        this._swatches.forEach((swatch, i) => {
            const rgb = app.rawColors[i];
            const hex = rgb ? ColorUtils.rgbToHex(...rgb) : 'transparent';
            css += `.palette-swatch-${i} { background-color: ${hex}; border-radius: 6px; ` +
                'border: 1px solid rgba(255, 255, 255, 0.2); }\n';
            swatch.set_tooltip_text(rgb ? `${i + 1}. szín: ${hex}, RGB(${rgb.join(', ')})` : null);
        });

        this._cssProvider.load_from_string(css);
    }
});

new ThiefSwitchPreviewApp().run([System.programInvocationName, ...ARGV]);
