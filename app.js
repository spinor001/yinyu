"use strict";
const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const ico = (k) =>
  `<svg class="${k.toLowerCase()}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${icons[k]}</svg>`;
document
  .querySelectorAll("[data-i]")
  .forEach((i) => (i.outerHTML = ico(i.dataset.i)));
const btn = (k, t, a = "") =>
  `<button title="${esc(t)}" aria-label="${esc(t)}" ${a}>${ico(k)}</button>`;
const clock = (n) =>
  Number.isFinite(n)
    ? [Math.floor(n / 60), Math.floor(n % 60)]
        .map((v) => String(v).padStart(2, "0"))
        .join(":")
    : "--:--";
const dialog = $("dialog"),
  audio = new Audio(),
  hero = $("#hero");
let toastTimer;
function toast(msg) {
  clearTimeout(toastTimer);
  $("#toast").textContent = msg;
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 3600);
}
function modal(title, html) {
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<div class="heading"><h2 class="ell">${esc(title)}</h2>${btn("X", "关闭")}</div>${html}`;
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.showModal();
}
const demos = ["落日航线", "霓虹漫步", "雾中岛屿"].map((title, i) => ({
  id: "demo" + i,
  title,
  artist: "音屿工作室",
  album: ["海岸来信", "城市节拍", "浮光"][i],
  style: ["Lo-Fi", "电子", "氛围"][i],
  source: "内置音乐",
  duration: [53, 54, 61][i],
  preview: "audio/" + (i + 1) + ".mp3",
  art: i + 1,
}));
const state = JSON.parse(localStorage.getItem("island") || "null") || {
  likes: [],
  recent: [],
  lists: [],
  online: {},
};
function save() {
  const used = new Set([
    ...state.likes,
    ...state.recent,
    ...state.lists.flatMap((l) => l.ids),
  ]);
  state.online = Object.fromEntries(
    [...used]
      .filter((id) => songs.get(id)?.url)
      .map((id) => [id, songs.get(id)]),
  );
  localStorage.setItem("island", JSON.stringify(state));
}
const songs = new Map(
  [...demos, ...Object.values(state.online)].map((t) => [t.id, t]),
);
let local = [],
  chart = JSON.parse(localStorage.getItem("chart") || "[]"),
  results = [],
  djTracks = [],
  djTerm = "",
  queue = [...demos],
  current = demos[0],
  slide = 0,
  page = "home",
  offset = 0,
  visible = [],
  busy = true,
  message = "",
  query = "",
  shuffle = false,
  single = false;
chart.forEach((t) => songs.set(t.id, t));
const byIds = (ids) => ids.map((id) => songs.get(id)).filter(Boolean);
const library = () => [...local, ...demos];
const labels = {
  home: "发现音乐",
  dj: "DJ 专区",
  library: "本地音乐",
  likes: "我的喜欢",
  recent: "最近播放",
  recordings: "我的录音",
  edits: "剪辑作品",
  search: "搜索结果",
};
const navItem = (id, k, t = labels[id]) =>
  `<button data-page="${id}" class="${page === id ? "active" : ""}">${ico(k)}<span class="ell">${esc(t)}</span></button>`;
function nav() {
  $("nav").innerHTML =
    "<small>音乐</small>" +
    navItem("home", "Compass") +
    navItem("dj", "Radio") +
    navItem("likes", "Heart") +
    navItem("recent", "History") +
    navItem("library", "FolderOpen") +
    "<small>创作工具</small>" +
    navItem("rec", "Mic", "录音机") +
    navItem("edit", "Scissors", "音频剪辑") +
    "<small>我的歌单" +
    btn("Plus", "新建歌单", 'data-page="new"') +
    "</small>" +
    navItem("recordings", "AudioLines") +
    navItem("edits", "ListMusic") +
    state.lists.map((l) => navItem(l.id, "Music2", l.name)).join("");
}
function go(id) {
  $("aside").classList.remove("open");
  if (id === "rec") return record();
  if (id === "edit") return editor(current.url ? library()[0] : current);
  if (id === "new") return createList();
  if (id !== "search") $("#search input").value = "";
  if (id === "dj") djTerm = "";
  const refresh =
    id === "dj" ||
    (id === "home" && (["search", "dj"].includes(page) || !chart.length));
  page = id;
  offset = 0;
  if (refresh) loadMusic();
  else render();
  window.scrollTo(0, 0);
}
$("nav").onclick = (e) => {
  let b = e.target.closest("button");
  if (b) go(b.dataset.page);
};
$("#menu").onclick = () => $("aside").classList.add("open");
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("aside")) $("aside").classList.remove("open");
});
function art(t) {
  return t.cover
    ? `<img class="art" alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(t.cover)}">`
    : `<span class="art s${t.art || 1}"></span>`;
}
document.addEventListener(
  "error",
  (e) => {
    if (e.target.tagName === "IMG")
      e.target.outerHTML = '<span class="art"></span>';
  },
  true,
);
function song(t) {
  return `<div class="song flex">${art(t)}<div class="ell"><b class="ell" title="${esc(t.title)}">${esc(t.title)}</b><small class="ell">${esc(t.artist)}</small></div></div>`;
}
const heart = (t) =>
  btn(
    "Heart",
    state.likes.includes(t.id) ? "取消喜欢" : "喜欢",
    `class="fav ${state.likes.includes(t.id) ? "liked" : ""}"`,
  );
function favorite(t) {
  state.likes = state.likes.includes(t.id)
    ? state.likes.filter((x) => x !== t.id)
    : [t.id, ...state.likes];
  save();
  render();
}
function banner() {
  let t = demos[slide];
  hero.className = "s" + t.art;
  $("h1").textContent = t.title;
  $("#hero p").textContent =
    ["沿着海风，听一场日落", "穿过夜色，跟随城市的节拍", "在薄雾里，慢慢放空"][
      slide
    ] +
    "  ·  " +
    t.style;
  $("#listen").innerHTML =
    current === t && !audio.paused
      ? ico("Pause") + "暂停播放"
      : ico("Play") + "立即播放";
  $("#like").innerHTML = ico("Heart");
  $("#like").classList.toggle("liked", state.likes.includes(t.id));
  $("#slides").innerHTML = demos
    .map(
      (d, i) =>
        `<button title="${d.title}" class="${i === slide ? "active" : ""}"></button>`,
    )
    .join("");
  Array.from($("#slides").children).forEach(
    (b, i) =>
      (b.onclick = () => {
        slide = i;
        banner();
      }),
  );
}
$("#listen").onclick = () => toggle(demos[slide], demos);
$("#like").onclick = () => favorite(demos[slide]);
function render() {
  nav();
  banner();
  const list = state.lists.find((l) => l.id === page);
  hero.hidden = page !== "home";
  $("#styles").hidden = page !== "dj";
  $("#search input").placeholder =
    page === "dj" ? "在 Audius 搜索 DJ、曲名或风格" : "搜索歌曲、歌手、专辑";
  for (const b of $("#styles").children)
    b.classList.toggle("primary", b.dataset.term === djTerm);
  $("main h2").textContent =
    page === "home" ? "推荐歌曲" : list?.name || labels[page];
  $("#change").hidden = !["home", "search", "dj"].includes(page) && !list;
  $("#change").innerHTML = list
    ? ico("Trash2") + "删除歌单"
    : ico("RefreshCw") + (page === "home" && chart.length ? "换一批" : "刷新");
  $("#status").textContent = ["home", "search", "dj"].includes(page)
    ? busy
      ? "正在获取音乐信息…"
      : message
    : "";
  let feed = [...chart.slice(offset), ...chart.slice(0, offset)];
  const matches = library().filter((t) =>
    [t.title, t.album, t.artist]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  visible =
    {
      home: offset ? feed : [...demos, ...feed],
      search: [...matches, ...results],
      dj: djTracks,
      library: library(),
      likes: byIds(state.likes),
      recent: byIds(state.recent),
      recordings: local.filter((t) => t.kind === "rec"),
      edits: local.filter((t) => t.kind === "edit"),
    }[page] || byIds(list.ids);
  $("#all").disabled = !visible.some((t) => t.preview);
  $("#tracks").innerHTML = visible.length
    ? `<div class="row head"><span>#</span><span>歌曲</span><span>专辑</span><span>来源</span><span>时长</span></div>` +
      visible
        .map(
          (t, i) => `
 <div class="row ${current.id === t.id ? "current" : ""}" data-n="${i}" tabindex="0" role="group" aria-label="${esc(t.title)}">
 <span>${current.id === t.id ? ico("AudioLines") : String(i + 1).padStart(2, "0")}</span>${song(t)}
 <span title="${esc(t.album)}">${esc(t.album || "—")}</span><span>${esc(t.source)}${t.url && t.preview && t.source !== "Audius" ? "<em>试听</em>" : ""}</span>
 <span>${t.duration ? clock(t.duration) : "—"}</span>${heart(t)}${btn("Ellipsis", "更多")}</div>`,
        )
        .join("")
    : '<div class="empty">' +
      (["dj", "search"].includes(page)
        ? busy || message
          ? ""
          : "没有匹配的歌曲"
        : {
            likes: "点击歌曲旁的爱心收藏音乐",
            recent: "播放过的歌曲会显示在这里",
            recordings: "使用录音机创建第一条录音",
            edits: "在音频剪辑中保存片段",
          }[page] || "点击歌曲旁的更多按钮添加歌曲") +
      "</div>";
  $("#now").innerHTML = song(current) + heart(current);
  $("#now button").onclick = () => favorite(current);
}
$("#tracks").onclick = (e) => {
  let r = e.target.closest("[data-n]");
  if (!r) return;
  let t = visible[r.dataset.n];
  if (e.target.closest(".fav")) favorite(t);
  else if (e.target.closest("button") || !t.preview) more(t);
  else toggle(t, visible);
};
$("#tracks").onkeydown = (e) => {
  if (e.key === "Enter" && e.target.matches(".row")) e.target.click();
};
$("#all").onclick = () =>
  start(
    visible.find((t) => t.preview),
    visible,
  );
$("#change").onclick = () => {
  if (page === "home" && chart.length) {
    offset = (offset + 7) % chart.length;
    slide = (slide + 1) % 3;
    render();
  } else if (["search", "home", "dj"].includes(page)) loadMusic();
  else if (confirm("删除这个歌单？歌曲会保留。")) {
    state.lists = state.lists.filter((l) => l.id !== page);
    save();
    go("home");
  }
};
function createList(t) {
  modal(
    "新建歌单",
    '<input id="name" maxlength="30" placeholder="歌单名称"><div class="flex"><button class="primary pill">创建</button></div>',
  );
  $("#name").focus();
  $("#name").onkeydown = (e) => {
    if (e.key === "Enter") $("dialog .primary").click();
  };
  $("dialog .primary").onclick = () => {
    const name = $("#name").value.trim();
    if (!name) return $("#name").focus();
    let id = crypto.randomUUID();
    state.lists.push({ id, name, ids: t ? [t.id] : [] });
    save();
    dialog.close();
    go(id);
  };
}
function choices(title, items) {
  modal(
    title,
    items
      .map(
        ([k, s]) =>
          `<button>${ico(k)}<span class="ell">${esc(s)}</span></button>`,
      )
      .join(""),
  );
  dialog.querySelectorAll(":scope>button").forEach(
    (b, i) =>
      (b.onclick = () => {
        dialog.close();
        items[i][2]();
      }),
  );
}
function more(t) {
  const items = [
    [
      "ListPlus",
      "添加到歌单",
      () =>
        choices("选择歌单", [
          ["Plus", "新建歌单", () => createList(t)],
          ...state.lists.map((l) => [
            "Music2",
            l.name,
            () => {
              if (!l.ids.includes(t.id)) l.ids.push(t.id);
              save();
              render();
              toast("已添加到 " + l.name);
            },
          ]),
        ]),
    ],
  ];
  if (t.url)
    items.push([
      "ExternalLink",
      "在 " + t.source + " 打开",
      () => window.open(t.url, "_blank", "noopener"),
    ]);
  else items.push(["Scissors", "剪辑音频", () => editor(t)]);
  const list = state.lists.find((l) => l.id === page);
  if (list)
    items.push([
      "Trash2",
      "从歌单移除",
      () => {
        list.ids = list.ids.filter((id) => id !== t.id);
        save();
        render();
      },
    ]);
  if (t.blob)
    items.push(
      ["Download", "下载音频", () => download(t.blob, t.title)],
      ["Trash2", "从本地音乐删除", () => removeLocal(t)],
    );
  choices(t.title, items);
}
let serial = 0;
async function loadMusic() {
  const search = page === "search",
    n = ++serial;
  if (page === "dj") djTracks = [];
  busy = true;
  message = "";
  render();
  try {
    const dj = page === "dj";
    const data = dj
      ? await djCatalog(djTerm)
      : await catalog(search ? query : "");
    if (serial !== n) return;
    let rows = data.tracks.map((t) => {
      t.id = t.url || t.artist + t.title;
      songs.set(t.id, t);
      return t;
    });
    if (dj) djTracks = rows;
    else if (search) results = rows;
    else if (rows.length) {
      chart = rows;
      try {
        localStorage.setItem("chart", JSON.stringify(chart));
      } catch {}
    }
    message =
      data.errors.join(" · ") +
      (!dj && !search && !rows.length && chart.length ? " · 显示上次榜单" : "");
  } catch {
    if (n === serial) message = "在线音乐暂不可用，仍可使用本地音乐";
  } finally {
    if (n === serial) {
      busy = false;
      render();
    }
  }
}
$("#styles").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  djTerm = b.dataset.term;
  $("#search input").value = "";
  loadMusic();
};
$("#search").onsubmit = (e) => {
  e.preventDefault();
  if (page === "dj") {
    djTerm = $("#search input").value.trim();
    return loadMusic();
  }
  query = $("#search input").value.trim();
  results = [];
  go(query ? "search" : "home");
  if (query) loadMusic();
};
$("#search input").onsearch = () => {
  if (!$("#search input").value && page === "search") go("home");
  if (!$("#search input").value && page === "dj" && djTerm) {
    djTerm = "";
    loadMusic();
  }
};
setInterval(() => {
  if (page === "home" && !busy) loadMusic();
}, 180000);
function start(t, list) {
  if (!t) return;
  if (list) queue = list.filter((s) => s.preview);
  current = songs.get(t.id) || t;
  audio.src = current.preview;
  render();
  resume();
}
// Deezer signs preview URLs. Re-query saved tracks if an old link fails.
async function recoverPreview(track) {
  try {
    const result = await catalog(
      (track.title + " " + track.artist).slice(0, 120),
    );
    const fresh = result.tracks.find(
      (t) => t.url === track.url && t.preview && t.preview !== track.preview,
    );
    if (fresh && current === track && audio.error) {
      track.preview = fresh.preview;
      audio.src = fresh.preview;
      await audio.play();
      return;
    }
  } catch {}
  if (current === track) toast("试听不可用，可从更多菜单打开原平台");
}
function resume() {
  audio.play().catch((e) => {
    if (e.name === "AbortError") return;
    if (current.source === "Deezer") return recoverPreview(current);
    toast(
      current.url ? "试听不可用，可从更多菜单打开原平台" : "无法播放该音频",
    );
  });
}
function toggle(t = current, list) {
  if (current.id !== t.id || audio.error) return start(t, list);
  if (list) queue = list.filter((s) => s.preview);
  if (audio.paused) resume();
  else audio.pause();
}
function step(dir) {
  let i = queue.findIndex((t) => t.id === current.id);
  if (shuffle && queue.length > 1)
    dir = 1 + Math.floor(Math.random() * (queue.length - 1));
  start(queue[(i + dir + queue.length) % queue.length]);
}
audio.src = current.preview;
audio.onplaying = () => {
  state.recent = [
    current.id,
    ...state.recent.filter((id) => id !== current.id),
  ].slice(0, 100);
  save();
  if (page === "recent") render();
};
audio.onended = () => (single ? resume() : step(1));
function controls() {
  $("#play").innerHTML = ico(audio.paused ? "Play" : "Pause");
  $("#play").title = audio.paused ? "播放" : "暂停";
  banner();
}
audio.onplay = audio.onpause = controls;
$("#play").onclick = () => toggle();
$("#prev").onclick = () => step(-1);
$("#next").onclick = () => step(1);
$("#shuffle").onclick = () =>
  $("#shuffle").classList.toggle("active", (shuffle = !shuffle));
$("#repeat").onclick = () => {
  single = !single;
  $("#repeat").innerHTML = ico(single ? "Repeat1" : "Repeat");
  $("#repeat").title = single ? "单曲循环" : "列表循环";
  $("#repeat").classList.toggle("active", single);
};
$("#queue").onclick = () =>
  choices(
    "播放队列",
    queue.map((t) => [
      t.id === current.id ? "AudioLines" : "Music2",
      t.title + " · " + t.artist,
      () => start(t),
    ]),
  );
const seek = $("#seek"),
  volume = $("#volume");
function paint(input) {
  input.style.setProperty("--pos", (input.value / input.max) * 100 + "%");
}
audio.ontimeupdate = audio.ondurationchange = () => {
  const d = Number.isFinite(audio.duration) ? audio.duration : current.duration;
  $(".seek time").textContent = clock(audio.currentTime);
  $(".seek time:last-child").textContent = d ? clock(d) : "--:--";
  seek.max = d || 1;
  seek.value = audio.currentTime;
  paint(seek);
};
seek.oninput = () => {
  audio.currentTime = +seek.value;
  paint(seek);
};
volume.oninput = () => {
  audio.volume = +volume.value;
  audio.muted = false;
  volumeUI();
};
function volumeUI() {
  volume.value = audio.muted ? 0 : audio.volume;
  paint(volume);
  $("#mute").innerHTML = ico(+volume.value ? "Volume2" : "VolumeX");
}
$("#mute").onclick = () => {
  if (!audio.volume) {
    audio.volume = 0.8;
    audio.muted = false;
  } else audio.muted = !audio.muted;
  volumeUI();
};
document.onkeydown = (e) => {
  if (dialog.open || e.target.matches("input,button,select")) return;
  if (e.code === "Space") {
    e.preventDefault();
    toggle();
  }
  if (e.key === "/") {
    e.preventDefault();
    $("#search input").focus();
  }
};
volume.oninput();
controls();
loadMusic();
