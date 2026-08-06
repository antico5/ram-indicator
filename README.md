# RAM Percent

A GNOME Shell extension that shows memory pressure as a percentage in the top bar.

```
40 %   en   📶 🔊 🔋 92 %
```

- **100%** = real RAM exhausted. zram is included automatically — its pages live
  *compressed inside real RAM*, so they are already subtracted from `MemAvailable`.
- **Above 100%** = pages have landed on real disk swap.

Formula: `(MemTotal − MemAvailable + disk_swap_used) / MemTotal`

`disk_swap_used` is read from `/proc/swaps` with `/dev/zram*` entries excluded, so only
a real swap file/partition can push the reading past 100%.

The label turns orange at 85% and red at 100%. Click it for a breakdown: RAM used, zram
stored → actual RAM footprint with live compression ratio, disk swap, reclaimable cache.

## Requirements

GNOME Shell 42–44. No dependencies, no background process — it runs inside `gnome-shell`
and polls `/proc/meminfo` and `/proc/swaps` every 3 seconds.

## Install

```sh
cp -a . ~/.local/share/gnome-shell/extensions/ram-percent@local
```

The directory name **must** be `ram-percent@local`, matching `uuid` in `metadata.json`.

Then make the shell scan for it:

- **X11:** press `Alt`+`F2`, type `r`, press `Enter`
- **Wayland:** log out and back in

Finally enable it:

```sh
gsettings set org.gnome.shell disable-user-extensions false   # only if user extensions are off
gnome-extensions enable ram-percent@local
```

Verify:

```sh
gnome-extensions info ram-percent@local     # should print State: ENABLED
```

## Updating

Once the shell knows about the extension, changes to `extension.js` need only a shell
restart (`Alt`+`F2` → `r`), not a re-scan. A full reinstall is never necessary.

## Uninstall

```sh
gnome-extensions disable ram-percent@local
rm -rf ~/.local/share/gnome-shell/extensions/ram-percent@local
```

## Gotchas

- **Never run `gnome-shell --replace`** to reload the shell. On NVIDIA + X11 the GL context
  cannot be handed to the replacing process and it kills the whole session. Use `Alt`+`F2` → `r`.
- If extensions silently stop loading after a shell crash, GNOME's crash guard
  (`/run/user/$UID/gnome-shell-disable-extensions`) has force-set
  `org.gnome.shell disable-user-extensions` to `true`. Set it back to `false`.
- `Alt`+`F2` → `r` only *reloads* the shell; a brand-new extension directory is picked up by
  the same action, but `gnome-extensions enable` will report "doesn't exist" until that
  scan has happened.

## Files

| File | Purpose |
| --- | --- |
| `extension.js` | Indicator, `/proc` parsing, percentage math |
| `metadata.json` | UUID, name, supported shell versions |
| `stylesheet.css` | Panel label styling, warn/crit colors |
