#!/bin/sh
set -eu
cd "$(dirname "$0")"
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$unit_dir"
cat > "$unit_dir/yinyu.service" <<UNIT
[Unit]
Description=音屿音乐播放器

[Service]
Type=exec
ExecStart=/usr/bin/python3 "$PWD/server.py"
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
UNIT
if systemctl --user show yinyu.service -p Transient --value | grep -qx yes; then
    systemctl --user stop yinyu.service
fi
systemctl --user daemon-reload
systemctl --user enable --now yinyu.service
loginctl enable-linger "$(id -un)"
