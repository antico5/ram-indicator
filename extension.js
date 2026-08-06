/* RAM Percent — GNOME Shell top-bar memory gauge.
 *
 * Scale: 100% == real RAM exhausted, >100% == disk swap holds data.
 * zram needs no separate term: its pages sit compressed in real RAM, so they
 * are already subtracted from MemAvailable.
 */

const { GLib, GObject, St, Clutter } = imports.gi;

const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;

const REFRESH_SECONDS = 3;
const WARN_PERCENT = 85;
const CRIT_PERCENT = 100;

function readFile(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok)
            return null;
        return new TextDecoder().decode(bytes);
    } catch (e) {
        return null;
    }
}

/* /proc/meminfo -> { MemTotal: kB, ... } */
function readMeminfo() {
    const txt = readFile('/proc/meminfo');
    const out = {};
    if (!txt)
        return out;
    for (const line of txt.split('\n')) {
        const colon = line.indexOf(':');
        if (colon < 0)
            continue;
        out[line.slice(0, colon)] = parseInt(line.slice(colon + 1), 10) || 0;
    }
    return out;
}

/* Used kB across every swap area that is NOT zram, i.e. real disk swap. */
function readSwaps() {
    const txt = readFile('/proc/swaps');
    const res = { diskUsed: 0, diskTotal: 0, zramUsed: 0, zramTotal: 0 };
    if (!txt)
        return res;
    for (const line of txt.split('\n').slice(1)) {
        if (!line.trim())
            continue;
        const f = line.trim().split(/\s+/);
        if (f.length < 4)
            continue;
        const size = parseInt(f[2], 10) || 0;
        const used = parseInt(f[3], 10) || 0;
        if (f[0].startsWith('/dev/zram')) {
            res.zramUsed += used;
            res.zramTotal += size;
        } else {
            res.diskUsed += used;
            res.diskTotal += size;
        }
    }
    return res;
}

/* Physical RAM (kB) that zram's compressed pages actually occupy. */
function readZramFootprint() {
    let bytes = 0;
    for (let i = 0; i < 16; i++) {
        const stat = readFile(`/sys/block/zram${i}/mm_stat`);
        if (!stat)
            continue;
        const f = stat.trim().split(/\s+/);
        if (f.length >= 3)
            bytes += parseInt(f[2], 10) || 0; // mem_used_total
    }
    return Math.round(bytes / 1024);
}

function fmt(kb) {
    const units = ['K', 'M', 'G', 'T'];
    let v = kb;
    let u = 0;
    while (v >= 1024 && u < units.length - 1) {
        v /= 1024;
        u++;
    }
    return `${v.toFixed(v < 10 ? 1 : 0)} ${units[u]}iB`;
}

function sample() {
    const mem = readMeminfo();
    const swaps = readSwaps();
    const total = mem.MemTotal || 0;
    const available = mem.MemAvailable || 0;
    const ramUsed = Math.max(0, total - available);
    const diskUsed = swaps.diskUsed;

    const percent = total > 0 ? ((ramUsed + diskUsed) / total) * 100 : 0;

    return {
        percent,
        total,
        ramUsed,
        diskUsed,
        diskTotal: swaps.diskTotal,
        zramUsed: swaps.zramUsed,
        zramTotal: swaps.zramTotal,
        zramFootprint: readZramFootprint(),
        cached: (mem.Cached || 0) + (mem.Buffers || 0) + (mem.SReclaimable || 0),
    };
}

const RamIndicator = GObject.registerClass(
class RamIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.5, 'RAM Percent', false);

        this._label = new St.Label({
            text: '-- %',
            style_class: 'ram-percent-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._label);

        this._items = {};
        for (const key of ['ram', 'zram', 'disk', 'cache', 'note']) {
            const item = new PopupMenu.PopupMenuItem('', { reactive: false });
            this._items[key] = item;
            this.menu.addMenuItem(item);
        }

        this._update();
        this._timer = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT, REFRESH_SECONDS, () => {
                this._update();
                return GLib.SOURCE_CONTINUE;
            });
    }

    _update() {
        const s = sample();
        const pct = Math.round(s.percent);

        this._label.text = `${pct} %`;
        this._label.remove_style_class_name('ram-percent-warn');
        this._label.remove_style_class_name('ram-percent-crit');
        if (s.percent >= CRIT_PERCENT)
            this._label.add_style_class_name('ram-percent-crit');
        else if (s.percent >= WARN_PERCENT)
            this._label.add_style_class_name('ram-percent-warn');

        const ramPct = s.total ? Math.round((s.ramUsed / s.total) * 100) : 0;
        this._items.ram.label.text =
            `RAM   ${fmt(s.ramUsed)} / ${fmt(s.total)}  (${ramPct}%)`;

        if (s.zramTotal > 0) {
            const ratio = s.zramFootprint > 0
                ? (s.zramUsed / s.zramFootprint).toFixed(1) : '1.0';
            this._items.zram.label.text =
                `zram  ${fmt(s.zramUsed)} stored → ${fmt(s.zramFootprint)} in RAM (${ratio}×)`;
            this._items.zram.visible = true;
        } else {
            this._items.zram.visible = false;
        }

        if (s.diskTotal > 0) {
            this._items.disk.label.text =
                `swap  ${fmt(s.diskUsed)} / ${fmt(s.diskTotal)} on disk`;
            this._items.disk.visible = true;
        } else {
            this._items.disk.visible = false;
        }

        this._items.cache.label.text = `cache ${fmt(s.cached)} reclaimable`;
        this._items.note.label.text = s.diskUsed > 0
            ? '⚠ over 100%: paging to disk'
            : '100% = real RAM full (zram included)';
    }

    destroy() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = null;
        }
        super.destroy();
    }
});

let indicator = null;

function init() {
}

function enable() {
    indicator = new RamIndicator();
    // position 0 in the right box == leftmost, just before the keyboard/"en" item
    Main.panel.addToStatusArea('ram-percent', indicator, 0, 'right');
}

function disable() {
    if (indicator) {
        indicator.destroy();
        indicator = null;
    }
}
