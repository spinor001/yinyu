"use strict";
const database = new Promise((resolve, reject) => {
  const req = indexedDB.open("island-audio", 1);
  req.onupgradeneeded = () =>
    req.result.createObjectStore("tracks", { keyPath: "id" });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function dbAction(action, arg) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "tracks",
      action === "getAll" ? "readonly" : "readwrite",
    );
    const store = tx.objectStore("tracks");
    const req = action === "getAll" ? store.getAll() : store[action](arg);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}
function register(t) {
  t.preview = URL.createObjectURL(t.blob);
  local.unshift(t);
  songs.set(t.id, t);
}
dbAction("getAll")
  .then((rows) => {
    rows.sort((a, b) => a.created - b.created).forEach(register);
    render();
  })
  .catch(() => toast("无法读取本地库，请检查浏览器存储权限"));
function download(blob, title) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const ext =
    blob.name?.split(".").pop() ||
    { "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/wav": "wav" }[
      blob.type.split(";")[0]
    ] ||
    "webm";
  a.download = title + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function addLocal(blob, title, kind, duration) {
  const album = { rec: "我的录音", edit: "剪辑作品", file: "导入音频" }[kind];
  const t = {
    id: crypto.randomUUID(),
    created: Date.now(),
    title,
    artist: "本地音频",
    album,
    source: "本地",
    duration,
    blob,
    kind,
    art: (local.length % 3) + 1,
  };
  try {
    await dbAction("put", t);
  } catch {
    toast("浏览器空间不足或禁止存储，仅本次有效，请及时下载");
  }
  register(t);
  return t;
}
async function removeLocal(t) {
  if (!confirm("删除《" + t.title + "》？此操作会移除浏览器内保存的副本。"))
    return;
  try {
    await dbAction("delete", t.id);
  } catch {
    toast("本地库删除失败");
    return;
  }
  local = local.filter((s) => s !== t);
  songs.delete(t.id);
  queue = queue.filter((s) => s !== t);
  if (!queue.length) queue = [...demos];
  if (current === t) {
    audio.pause();
    current = queue[0];
    audio.src = current.preview;
  }
  URL.revokeObjectURL(t.preview);
  for (let ids of [
    state.likes,
    state.recent,
    ...state.lists.map((l) => l.ids),
  ]) {
    if (ids.includes(t.id)) ids.splice(ids.indexOf(t.id), 1);
  }
  save();
  render();
}
let context;
function engine() {
  context ??= new AudioContext();
  if (context.state === "suspended") context.resume();
  return context;
}
const files = $("#files");
$("#import").onclick = () => files.click();
files.onchange = async () => {
  const selected = Array.from(files.files);
  files.value = "";
  let ok = 0;
  for (let f of selected) {
    try {
      const decoded = await engine().decodeAudioData(await f.arrayBuffer());
      await addLocal(
        f,
        f.name.replace(/\.[^.]+$/, ""),
        "file",
        decoded.duration,
      );
      ok++;
    } catch {
      console.warn("音频格式不支持或文件损坏");
    }
  }
  if (ok) go("library");
  if (ok !== selected.length)
    toast(
      "已导入 " +
        ok +
        " 首，另有 " +
        (selected.length - ok) +
        " 个文件无法解码",
    );
};
$("#mic").onclick = record;
function record() {
  modal(
    "录音机",
    '<div id="timer">00:00</div><canvas width="960" height="290"></canvas><p id="hint">仅在本机录制和保存音频</p><div class="flex"><button class="primary pill" id="begin">' +
      ico("Mic") +
      '开始录音</button><button class="pill" id="stop" hidden>停止并保存</button></div>',
  );
  const begin = $("#begin"),
    stop = $("#stop"),
    hint = $("#hint"),
    timer = $("#timer"),
    canvas = $("canvas"),
    g = canvas.getContext("2d");
  let stream,
    rec,
    frame,
    started,
    elapsed = 0,
    parts = [];
  const release = () => {
    cancelAnimationFrame(frame);
    stream?.getTracks().forEach((t) => t.stop());
  };
  dialog.addEventListener(
    "close",
    () => {
      if (rec && rec.state !== "inactive") rec.stop();
      release();
    },
    { once: true },
  );
  begin.onclick = async () => {
    if (rec) {
      if (rec.state === "recording") {
        rec.pause();
        elapsed += performance.now() - started;
        begin.innerHTML = ico("Mic") + "继续录音";
        hint.textContent = "已暂停";
      } else {
        started = performance.now();
        rec.resume();
        begin.innerHTML = ico("Pause") + "暂停录音";
        hint.textContent = "正在录音";
      }
      return;
    }
    audio.pause();
    begin.disabled = true;
    hint.textContent = "请允许浏览器访问麦克风";
    try {
      const ctx = engine();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!begin.isConnected || !dialog.open) {
        release();
        return;
      }
      rec = new MediaRecorder(stream);
      let meter = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(meter);
      const samples = new Uint8Array(meter.fftSize);
      function draw() {
        timer.textContent = clock(
          (elapsed +
            (rec.state === "recording" ? performance.now() - started : 0)) /
            1000,
        );
        meter.getByteTimeDomainData(samples);
        g.clearRect(0, 0, 960, 290);
        g.strokeStyle = "#7054ec";
        g.lineWidth = 3;
        g.beginPath();
        samples.forEach((s, i) =>
          g.lineTo((i * 960) / samples.length, 145 + (s - 128) * 1.08),
        );
        g.stroke();
        frame = requestAnimationFrame(draw);
      }
      rec.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      rec.onstop = async () => {
        release();
        const blob = new Blob(parts, { type: rec.mimeType || parts[0]?.type });
        try {
          let decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
          await addLocal(
            blob,
            "录音 " + new Date().toLocaleString("zh-CN"),
            "rec",
            decoded.duration,
          );
          if (begin.isConnected && dialog.open) dialog.close();
          go("recordings");
        } catch {
          if (begin.isConnected && dialog.open) dialog.close();
          toast("录音过短或无法解码" + (blob.size ? "，已下载原始录音" : ""));
          if (blob.size) download(blob, "录音");
        }
      };
      rec.start();
      started = performance.now();
      draw();
      hint.textContent = "正在录音，关闭窗口也会保存";
      begin.innerHTML = ico("Pause") + "暂停录音";
      begin.disabled = false;
      stop.hidden = false;
      stop.onclick = () => {
        begin.disabled = stop.disabled = true;
        rec.stop();
        release();
      };
    } catch {
      release();
      rec = null;
      begin.disabled = false;
      hint.textContent =
        "无法访问麦克风，请检查设备和浏览器权限，在 localhost 或 HTTPS 下重试";
    }
  };
}
// Interleaved little-endian PCM, with sample-aligned selection boundaries.
function wav(buffer, from, to) {
  const count = Math.min(2, buffer.numberOfChannels),
    rate = buffer.sampleRate;
  const start = Math.round(from * rate),
    end = Math.min(buffer.length, Math.round(to * rate));
  const size = (end - start) * count * 2;
  const view = new DataView(new ArrayBuffer(44 + size));
  const str = (i, s) =>
    [...s].forEach((c, j) => view.setUint8(i + j, c.charCodeAt(0)));
  const u32 = (i, v) => view.setUint32(i, v, true),
    u16 = (i, v) => view.setUint16(i, v, true);
  str(0, "RIFF");
  u32(4, 36 + size);
  str(8, "WAVEfmt ");
  u32(16, 16);
  u16(20, 1);
  u16(22, count);
  u32(24, rate);
  u32(28, rate * count * 2);
  u16(32, count * 2);
  u16(34, 16);
  str(36, "data");
  u32(40, size);
  for (let c = 0; c < count; c++) {
    const samples = buffer.getChannelData(c);
    for (let j = start; j < end; j++)
      view.setInt16(
        44 + ((j - start) * count + c) * 2,
        Math.round(Math.max(-1, Math.min(1, samples[j])) * 32767),
        true,
      );
  }
  return new Blob([view], { type: "audio/wav" });
}
$("#cut").onclick = () =>
  current.url ? toast("在线试听无法剪辑，请先导入本地音频") : editor(current);
async function editor(t) {
  audio.pause();
  const options = library();
  modal(
    "音频剪辑",
    `<select aria-label="选择音频">${options.map((s) => `<option ${t === s ? "selected" : ""}>${esc(s.title)}</option>`).join("")}</select><p id="info">正在解码…</p><div id="tools" hidden>
 <canvas width="960" height="290"></canvas><div class="flex">
 <label>开始（秒）<input type="number" min="0" step="0.001" id="from" value="0"></label>
 <label>结束（秒）<input type="number" min="0" step="0.001" id="to"></label></div>
 <div class="flex"><button class="pill" id="preview">试听选区</button><button id="keep" class="primary pill">保存片段</button><button id="export" class="pill">导出 WAV</button></div></div>`,
  );
  const select = $("select"),
    info = $("#info"),
    ctx = engine();
  let source;
  function stop() {
    source?.stop();
    source = null;
  }
  select.onchange = () => {
    stop();
    editor(options[select.selectedIndex]);
  };
  dialog.addEventListener("close", stop, { once: true });
  let buffer;
  try {
    buffer = await ctx.decodeAudioData(
      await (t.blob || (await fetch(t.preview))).arrayBuffer(),
    );
  } catch {
    info.textContent = "无法解码此音频";
    return;
  }
  if (!select.isConnected || !dialog.open) return;
  $("#tools").hidden = false;
  const from = $("#from"),
    to = $("#to"),
    canvas = $("canvas"),
    g = canvas.getContext("2d");
  const data = buffer.getChannelData(0),
    duration = buffer.duration;
  from.max = to.max = to.value = duration.toFixed(3);
  let peaks = [];
  for (let i = 0; i < 240; i++) {
    let v = 0;
    for (
      let j = Math.floor((i * data.length) / 240);
      j < ((i + 1) * data.length) / 240;
      j++
    )
      v = Math.max(v, Math.abs(data[j]));
    peaks.push(Math.max(2, v * 143));
  }
  function draw() {
    stop();
    $("#preview").textContent = "试听选区";
    let a = +from.value,
      b = +to.value;
    let valid = from.value && to.value && a >= 0 && b <= +to.max && a < b;
    for (let button of document.querySelectorAll("#tools button"))
      button.disabled = !valid;
    info.textContent = valid
      ? "拖动波形调整选区 · 已选 " + (b - a).toFixed(3) + " 秒"
      : "请输入有效的起止时间，最大 " + to.max + " 秒";
    g.clearRect(0, 0, 960, 290);
    g.fillStyle = "#ddd6ff";
    g.fillRect((a / duration) * 960, 0, ((b - a) / duration) * 960, 290);
    peaks.forEach((v, i) => {
      g.fillStyle =
        (i / 240) * duration >= a && (i / 240) * duration < b
          ? "#7054ec"
          : "#bbbace";
      g.fillRect(i * 4, 145 - v, 2, 2 * v);
    });
  }
  from.oninput = to.oninput = draw;
  draw();
  let anchor;
  function point(e) {
    return (
      Math.max(
        0,
        Math.min(
          1,
          (e.clientX - canvas.getBoundingClientRect().left) /
            canvas.clientWidth,
        ),
      ) * duration
    );
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    anchor = point(e);
  };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    from.value = Math.min(anchor, point(e)).toFixed(3);
    to.value = Math.max(anchor, point(e)).toFixed(3);
    draw();
  };
  $("#preview").onclick = () => {
    if (source) return draw();
    ctx.resume();
    let s = (source = ctx.createBufferSource());
    s.buffer = buffer;
    s.connect(ctx.destination);
    s.onended = () => {
      if (source === s) {
        source = null;
        if (select.isConnected) $("#preview").textContent = "试听选区";
      }
    };
    s.start(0, +from.value, +to.value - from.value);
    $("#preview").textContent = "停止试听";
  };
  const title = t.title + " · 片段";
  $("#export").onclick = () =>
    download(wav(buffer, +from.value, +to.value), title);
  $("#keep").onclick = async (e) => {
    e.target.disabled = true;
    await addLocal(
      wav(buffer, +from.value, +to.value),
      title,
      "edit",
      +to.value - from.value,
    );
    if (select.isConnected) dialog.close();
    go("edits");
  };
}
