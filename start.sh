#!/bin/sh
# Run independently of the terminal for the current Linux user session.
set -eu
cd "$(dirname "$0")"
if ! systemctl --user is-active --quiet yinyu.service; then
    if systemctl --user is-enabled --quiet yinyu.service 2>/dev/null; then
        systemctl --user start yinyu.service
    else
        systemd-run --user --collect --unit=yinyu --description="音屿音乐播放器" \
            --working-directory="$PWD" --property=Restart=on-failure \
            --property=RestartSec=3 --property=Type=exec \
            "$(command -v python3)" "$PWD/server.py"
    fi
fi
for i in 1 2 3 4 5; do
    if systemctl --user is-active --quiet yinyu.service && curl -fs http://127.0.0.1:8765/ | grep -q '音屿'; then
        echo "音屿已启动 http://127.0.0.1:8765/"
        exit 0
    fi
    sleep 1
done
echo '启动失败，请运行 journalctl --user -u yinyu.service -n 20 查看原因。' >&2
exit 1
