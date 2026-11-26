import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const COLOR_MODES = ['all', 'card-only', 'container-only'];

export default class ThiefSwitchPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = (title, iconName) => {
            const p = new Adw.PreferencesPage({title, icon_name: iconName});
            window.add(p);
            return p;
        };
        const group = (parent, title, description = null) => {
            const g = new Adw.PreferencesGroup({title, description});
            parent.add(g);
            return g;
        };
        const switchRow = (parent, key, title, subtitle = null) => {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            parent.add(row);
        };
        // Limits come from the schema so the row and the key cannot disagree.
        const spinRow = (parent, key, title, subtitle, step, digits = 0) => {
            const [, [lower, upper]] = settings.settings_schema.get_key(key).get_range().recursiveUnpack();
            const row = new Adw.SpinRow({
                title,
                subtitle,
                digits,
                adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: step * 4}),
            });
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            parent.add(row);
        };

        const appearance = page(_('Appearance'), 'preferences-desktop-theme-symbolic');

        const colors = group(appearance, _('Icon colors'),
            _('Colors extracted from the icons of running applications'));
        const colorModeRow = new Adw.ComboRow({
            title: _('Color mode'),
            subtitle: _('Which elements take the icon color'),
            model: Gtk.StringList.new([
                _('Switcher window and selected card'),
                _('Selected card only'),
                _('Switcher window only'),
            ]),
        });
        colorModeRow.selected = Math.max(0, COLOR_MODES.indexOf(settings.get_string('color-mode')));
        colorModeRow.connect('notify::selected', () =>
            settings.set_string('color-mode', COLOR_MODES[colorModeRow.selected]));
        colors.add(colorModeRow);
        switchRow(colors, 'tint-unselected-cards', _('Tint unselected cards'),
            _('Each card gets a faint tint from its own icon color'));
        spinRow(colors, 'unselected-card-opacity', _('Unselected card tint strength'),
            _('Opacity of the tint behind unselected icons'), 0.05, 2);

        const container = group(appearance, _('Switcher window'),
            _('Size and style of the Alt+Tab popup'));
        switchRow(container, 'container-glow', _('Outer glow'),
            _('Glow around the popup in the color of the selected application'));
        spinRow(container, 'container-glow-size', _('Glow size'),
            _('Radius of the outer glow in pixels'), 2);
        spinRow(container, 'container-bg-opacity', _('Background tint strength'),
            _('Opacity of the selected application’s color in the background'), 0.05, 2);
        spinRow(container, 'container-border-width', _('Border width'), null, 1);
        spinRow(container, 'container-border-radius', _('Corner radius'), null, 2);
        spinRow(container, 'container-padding', _('Padding'),
            _('Distance between the cards and the edge of the popup'), 2);

        const cards = page(_('Cards'), 'view-app-grid-symbolic');

        const activeCard = group(cards, _('Selected card'),
            _('Highlight of the currently selected application'));
        switchRow(activeCard, 'active-card-glow', _('Card glow'),
            _('Glow around the selected card'));
        spinRow(activeCard, 'active-card-glow-size', _('Card glow size'), null, 2);
        spinRow(activeCard, 'active-card-opacity', _('Card background opacity'), null, 0.05, 2);
        spinRow(activeCard, 'card-border-radius', _('Card corner radius'), null, 2);

        const sizes = group(cards, _('Card and icon size'),
            _('On small cards the label, the paddings and the icon shrink to fit the card.'));
        spinRow(sizes, 'card-width', _('Card width'), _('Width of application cards in pixels'), 5);
        spinRow(sizes, 'card-height', _('Card height'), _('Height of application cards in pixels'), 5);
        spinRow(sizes, 'icon-size', _('Icon size'),
            _('Preferred icon size in pixels; smaller if the card does not fit it'), 8);
        spinRow(sizes, 'icon-spacing', _('Card spacing'), _('Distance between neighboring cards'), 2);

        const behavior = group(page(_('Behavior'), 'emblem-system-symbolic'), _('Switching'));
        switchRow(behavior, 'first-change-window', _('Select the previous item on open'),
            _('The previously used application or window is selected. When off, the current one stays selected.'));
        switchRow(behavior, 'current-workspace-only', _('Current workspace only'),
            _('The application switcher only shows applications with windows on the active workspace'));
    }
}
