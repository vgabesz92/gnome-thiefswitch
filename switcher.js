/**
 * ThiefAppSwitcher and ThiefWindowSwitcher: Alt+Tab switcher lists whose
 * popup and cards take the color of the selected application's icon.
 */

import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as AltTab from 'resource:///org/gnome/shell/ui/altTab.js';
import * as SwitcherPopup from 'resource:///org/gnome/shell/ui/switcherPopup.js';

import {
    readConfig, cardMetrics, containerColor, cardColor,
    labelDeclarations, containerDeclarations, cardDeclarations,
} from './cardStyle.js';

const APP_ICON_HOVER_TIMEOUT = 200; // milliseconds
const ARROW_WIDTH = 14;
const ARROW_HEIGHT = 8;

function getFilteredWindows(workspace) {
    const windows = global.display.get_tab_list(Meta.TabList.NORMAL_ALL, workspace);
    return windows
        .map(w => (w.is_attached_dialog() ? w.get_transient_for() : w))
        .filter((w, i, a) => w && !w.skip_taskbar && a.indexOf(w) === i);
}

const scaleFactor = () => St.ThemeContext.get_for_stage(global.stage).scale_factor;

/**
 * Common styling for both switchers. Settings are read once per popup: the
 * Shell creates a new popup every time Alt+Tab is pressed.
 */
const ThiefSwitcherList = GObject.registerClass(
class ThiefSwitcherList extends SwitcherPopup.SwitcherList {
    _init(squareItems, altTabPopup, settings, colorExtractor) {
        super._init(squareItems);

        this._cfg = readConfig(settings);
        this._metrics = cardMetrics(this._cfg);
        this._colorExtractor = colorExtractor;
        this._altTabPopup = altTabPopup;
        this._selectedPalette = null;

        // Card borders and glow reach past the list. Clipping and the edge
        // fade would cut them off, so clipping is only turned on while the
        // list overflows and has to scroll (see vfunc_allocate).
        this._scrollView.remove_style_class_name('hfade');
        this._setListClipping(false);
        this.clip_to_allocation = false;
        altTabPopup.clip_to_allocation = false;

        this._list.set_style(`padding: 0; spacing: ${this._cfg.iconSpacing}px;`);
        this._applyContainerStyle();
    }

    _setListClipping(clip) {
        this._list.clip_to_view = clip;
        this._scrollView.clip_to_allocation = clip;
    }

    vfunc_allocate(box) {
        super.vfunc_allocate(box);

        const [, naturalWidth] = this._list.get_preferred_width(-1);
        const overflows = naturalWidth > this._scrollView.allocation.get_width();
        if (this._list.clip_to_view !== overflows)
            this._setListClipping(overflows);
    }

    _bottomPadding() {
        return this._cfg.containerPadding;
    }

    _extraBottomHeight() {
        return 0;
    }

    _applyContainerStyle() {
        this.set_style(containerDeclarations(this._cfg, this._selectedPalette, this._bottomPadding()));
    }

    /** Applies card size, alignment and initial style to a new switcher item. */
    _setupItem(item, label, app) {
        const {cardWidth, cardHeight} = this._cfg;
        const scale = scaleFactor();

        item.add_style_class_name('thiefswitch-item');
        item.set({
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: false,
            y_expand: false,
        });
        item.set_size(cardWidth * scale, cardHeight * scale);
        item.min_width = cardWidth * scale;
        item.min_height = cardHeight * scale;

        item._thiefPalette = this._colorExtractor.getPaletteForApp(app);
        item._thiefLabel = label;
        if (label) {
            label.add_style_class_name('thiefswitch-label');
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            label.clutter_text.line_wrap = false;
        }
        this._styleItem(item, false);
    }

    _styleItem(item, active) {
        const {cardWidth, cardHeight} = this._cfg;
        const size = `width: ${cardWidth}px; min-width: ${cardWidth}px; max-width: ${cardWidth}px; ` +
            `height: ${cardHeight}px; min-height: ${cardHeight}px; max-height: ${cardHeight}px;`;
        item.set_style(`${size} ${cardDeclarations(this._cfg, this._metrics, item._thiefPalette, active)}`);

        if (item._thiefLabel) {
            const underlay = containerColor(this._cfg, this._selectedPalette);
            const background = cardColor(this._cfg, item._thiefPalette, active, underlay);
            item._thiefLabel.set_style(labelDeclarations(this._metrics, background));
        }
    }

    highlight(index, justOutline) {
        this._selectedPalette = this._items[index]?._thiefPalette ?? null;
        this._applyContainerStyle();
        // Label colors depend on the container tint, so every card is restyled.
        this._items.forEach((item, i) => this._styleItem(item, i === index));

        super.highlight(index, justOutline);
    }

    vfunc_get_preferred_height(_forWidth) {
        const scale = scaleFactor();
        let maxChildHeight = this._cfg.cardHeight * scale;
        for (const item of this._items)
            maxChildHeight = Math.max(maxChildHeight, item.get_preferred_height(-1)[1]);

        const padding = (this._cfg.containerPadding + this._bottomPadding()) * scale;
        const borders = 2 * this._cfg.containerBorderWidth * scale;
        const height = maxChildHeight + this._extraBottomHeight() + padding + borders;
        return [height, height];
    }
});

export const ThiefAppSwitcher = GObject.registerClass(
class ThiefAppSwitcher extends ThiefSwitcherList {
    _init(apps, altTabPopup, settings, colorExtractor) {
        super._init(false, altTabPopup, settings, colorExtractor);

        this.icons = [];
        this._arrows = [];
        this._delayedHighlighted = -1;
        this._mouseTimeOutId = 0;

        const workspace = this._cfg.currentWorkspaceOnly
            ? global.workspace_manager.get_active_workspace()
            : null;
        const allWindows = getFilteredWindows(workspace);
        const windowTracker = Shell.WindowTracker.get_default();

        for (const app of apps) {
            const appIcon = new AltTab.AppIcon(app);
            appIcon.cachedWindows = allWindows.filter(w => windowTracker.get_window_app(w) === app);
            if (appIcon.cachedWindows.length > 0)
                this._addIcon(appIcon);
        }

        this.connect('destroy', this._onDestroy.bind(this));
    }

    _bottomPadding() {
        // room for the multi-window arrow under the cards
        return this._cfg.containerPadding + 6;
    }

    _onDestroy() {
        if (this._mouseTimeOutId !== 0) {
            GLib.source_remove(this._mouseTimeOutId);
            this._mouseTimeOutId = 0;
        }
    }

    vfunc_allocate(box) {
        super.vfunc_allocate(box);

        const contentBox = this.get_theme_node().get_content_box(box);
        const childBox = new Clutter.ActorBox();
        this._items.forEach((item, i) => {
            const itemBox = item.allocation;
            childBox.x1 = contentBox.x1 + Math.floor(itemBox.x1 + (itemBox.x2 - itemBox.x1 - ARROW_WIDTH) / 2);
            childBox.x2 = childBox.x1 + ARROW_WIDTH;
            childBox.y1 = contentBox.y1 + itemBox.y2 + 4;
            childBox.y2 = childBox.y1 + ARROW_HEIGHT;
            this._arrows[i].allocate(childBox);
        });
    }

    _onItemMotion(item) {
        if (item === this._items[this._highlighted] ||
            item === this._items[this._delayedHighlighted])
            return Clutter.EVENT_PROPAGATE;

        const index = this._items.indexOf(item);

        if (this._mouseTimeOutId !== 0) {
            GLib.source_remove(this._mouseTimeOutId);
            this._delayedHighlighted = -1;
            this._mouseTimeOutId = 0;
        }

        if (this._altTabPopup.thumbnailsVisible) {
            this._delayedHighlighted = index;
            this._mouseTimeOutId = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, APP_ICON_HOVER_TIMEOUT, () => {
                this._enterItem(index);
                this._delayedHighlighted = -1;
                this._mouseTimeOutId = 0;
            });
        } else {
            this._itemEntered(index);
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _enterItem(index) {
        const [x, y] = global.get_pointer();
        const pickedActor = global.stage.get_actor_at_pos(Clutter.PickMode.ALL, x, y);
        if (this._items[index]?.contains(pickedActor))
            this._itemEntered(index);
    }

    highlight(n, justOutline) {
        const previous = this._highlighted;
        if (this.icons[previous]) {
            if (this.icons[previous].cachedWindows.length === 1)
                this._arrows[previous].hide();
            else
                this._arrows[previous].remove_style_pseudo_class('highlighted');
        }

        super.highlight(n, justOutline);

        if (this._highlighted !== -1 && this.icons[this._highlighted]) {
            if (justOutline && this.icons[this._highlighted].cachedWindows.length === 1)
                this._arrows[this._highlighted].show();
            else
                this._arrows[this._highlighted].add_style_pseudo_class('highlighted');
        }
    }

    _addIcon(appIcon) {
        this.icons.push(appIcon);
        appIcon.set_size(this._metrics.iconSize);
        const item = this.addItem(appIcon, appIcon.label);
        this._setupItem(item, appIcon.label, appIcon.app);

        appIcon.set({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        appIcon._iconBin.set({y_expand: false, y_align: Clutter.ActorAlign.CENTER});
        appIcon.label.set({y_expand: false, y_align: Clutter.ActorAlign.CENTER});

        appIcon.app.connectObject('notify::state', app => {
            if (app.state !== Shell.AppState.RUNNING)
                this._removeIcon(app);
        }, this);

        const arrow = new St.DrawingArea({style_class: 'switcher-arrow thiefswitch-arrow'});
        arrow.connect('repaint', () => SwitcherPopup.drawArrow(arrow, St.Side.BOTTOM));
        this.add_child(arrow);
        this._arrows.push(arrow);

        if (appIcon.cachedWindows.length === 1)
            arrow.hide();
        else
            item.add_accessible_state(Atk.StateType.EXPANDABLE);
    }

    _removeIcon(app) {
        const index = this.icons.findIndex(icon => icon.app === app);
        if (index === -1)
            return;

        this._arrows[index].destroy();
        this._arrows.splice(index, 1);
        this.icons.splice(index, 1);
        this.removeItem(index);
    }
});

export const ThiefWindowSwitcher = GObject.registerClass(
class ThiefWindowSwitcher extends ThiefSwitcherList {
    _init(windows, mode, altTabPopup, settings, colorExtractor) {
        super._init(true, altTabPopup, settings, colorExtractor);

        this._label = new St.Label({
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'thiefswitch-label',
        });
        this._label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.add_child(this._label);

        this.windows = windows;
        this.icons = [];

        const windowTracker = Shell.WindowTracker.get_default();
        for (const win of windows) {
            const icon = new AltTab.WindowIcon(win, mode);
            const item = this.addItem(icon, icon.label);
            this.icons.push(icon);
            // WindowIcon.label is only the accessible name; the title is shown in this._label.
            this._setupItem(item, null, windowTracker.get_window_app(win));

            icon.window.connectObject('unmanaged', w => this._removeWindow(w), this);
        }

        this._styleTitleLabel();
    }

    _labelSpacing() {
        return Math.round(8 * scaleFactor());
    }

    _extraBottomHeight() {
        return this._labelSpacing() + this._label.get_preferred_height(-1)[1];
    }

    _styleTitleLabel() {
        const background = containerColor(this._cfg, this._selectedPalette);
        this._label.set_style(labelDeclarations(this._metrics, background));
    }

    vfunc_allocate(box) {
        const contentBox = this.get_theme_node().get_content_box(box);
        const labelHeight = this._label.get_preferred_height(-1)[1];
        const extraBottom = labelHeight + this._labelSpacing();

        // Same approach as the stock WindowSwitcher: let the parent lay out
        // the items above the title, then restore the full allocation.
        box.y2 -= extraBottom;
        super.vfunc_allocate(box);
        box.y2 += extraBottom;
        this.set_allocation(box);

        const childBox = new Clutter.ActorBox();
        childBox.x1 = contentBox.x1;
        childBox.x2 = contentBox.x2;
        childBox.y2 = contentBox.y2;
        childBox.y1 = childBox.y2 - labelHeight;
        this._label.allocate(childBox);
    }

    highlight(index, justOutline) {
        super.highlight(index, justOutline);
        this._styleTitleLabel();
        this._label.set_text(index === -1 ? '' : this.icons[index].label.text);
    }

    _removeWindow(window) {
        const index = this.icons.findIndex(icon => icon.window === window);
        if (index === -1)
            return;

        this.icons.splice(index, 1);
        this.removeItem(index);
    }
});
