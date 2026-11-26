/**
 * ThiefSwitch: colors the Alt+Tab switcher with the dominant color of each
 * application's icon (Color Thief / MMCQ).
 */

import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AltTab from 'resource:///org/gnome/shell/ui/altTab.js';

import {IconColorExtractor} from './iconExtractor.js';
import {ThiefAppSwitcher, ThiefWindowSwitcher} from './switcher.js';

export default class ThiefSwitchExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._colorExtractor = new IconColorExtractor({stIconTheme: St.IconTheme.new()});
        this._injections = new InjectionManager();
        this._patchAltTab();
    }

    disable() {
        this._injections.clear();
        this._injections = null;
        this._colorExtractor.destroy();
        this._colorExtractor = null;
        this._settings = null;
    }

    _patchAltTab() {
        const settings = this._settings;
        const colorExtractor = this._colorExtractor;

        // The stock popups build their own switcher list in _init; it is
        // replaced right after, before the popup is shown.
        this._injections.overrideMethod(AltTab.AppSwitcherPopup.prototype, '_init',
            original => function (...args) {
                original.apply(this, args);
                this._switcherList.destroy();
                const apps = Shell.AppSystem.get_default().get_running();
                this._switcherList = new ThiefAppSwitcher(apps, this, settings, colorExtractor);
                this._items = this._switcherList.icons;
            });

        this._injections.overrideMethod(AltTab.WindowSwitcherPopup.prototype, '_init',
            original => function (...args) {
                original.apply(this, args);
                this._switcherList.destroy();
                const mode = this._settings.get_enum('app-icon-mode');
                this._switcherList = new ThiefWindowSwitcher(
                    this._getWindowList(), mode, this, settings, colorExtractor);
                this._items = this._switcherList.icons;
            });

        // GNOME preselects the previous item; with the setting off the
        // current one stays selected on a forward switch.
        const keepCurrentSelected = original => function (backward, binding) {
            const forward = !backward && !binding.endsWith('-backward') && !binding.startsWith('switch-group');
            if (forward && !settings.get_boolean('first-change-window')) {
                this._select(0);
                return;
            }
            original.call(this, backward, binding);
        };
        this._injections.overrideMethod(AltTab.AppSwitcherPopup.prototype, '_initialSelection', keepCurrentSelected);
        this._injections.overrideMethod(AltTab.WindowSwitcherPopup.prototype, '_initialSelection', keepCurrentSelected);
    }
}
