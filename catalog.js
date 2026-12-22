"use strict";
// GitHub Pages serves static files. Keep provider scripts away from the
// origin that owns the user's local library and microphone permissions.
function deezerJSON(path) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.sandbox = "allow-scripts";
    frame.referrerPolicy = "no-referrer";
    function finish(data) {
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      frame.remove();
      if (Array.isArray(data)) resolve(data);
      else reject(new Error("Deezer unavailable"));
    }
    function receive(event) {
      if (event.source === frame.contentWindow && event.origin === "null")
        finish(event.data?.data);
    }
    const timeout = setTimeout(() => finish(null), 8000);
    window.addEventListener("message", receive);
    const url = new URL("https://api.deezer.com/" + path);
    url.searchParams.set("output", "jsonp");
    url.searchParams.set("callback", "receive");
    frame.srcdoc = `<meta name="referrer" content="no-referrer"><script>function receive(result){parent.postMessage(result,"*")}</script><script src="${url.href.replaceAll("&", "&amp;")}" onerror="receive(null)"></script>`;
    document.body.append(frame);
  });
}
async function pagesApple(term) {
  const url = term
    ? "https://itunes.apple.com/search?" +
      new URLSearchParams({ term, country: "tw", entity: "song", limit: 20 })
    : "https://itunes.apple.com/tw/rss/topsongs/limit=25/json";
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    referrerPolicy: "no-referrer",
  });
  const data = await response.json();
  if (term)
    return data.results.map((t) => ({
      title: t.trackName,
      artist: t.artistName,
      album: t.collectionName,
      cover: t.artworkUrl100,
      url: t.trackViewUrl,
      preview: t.previewUrl,
      duration: Math.round(t.trackTimeMillis / 1000) || 0,
    }));
  return data.feed.entry.map((t) => ({
    title: t["im:name"].label,
    artist: t["im:artist"].label,
    album: t["im:collection"]?.["im:name"]?.label,
    cover: t["im:image"].at(-1).label,
    url: t.id.label,
    preview: []
      .concat(t.link)
      .find((l) => l?.attributes?.["im:assetType"] === "preview")?.attributes
      .href,
    duration: 0,
  }));
}
async function pagesDeezer(term) {
  const rows = await deezerJSON(
    term
      ? "search?" + new URLSearchParams({ q: term, limit: 20 })
      : "chart/0/tracks",
  );
  return rows.map((t) => ({
    title: t.title,
    artist: t.artist.name,
    album: t.album.title,
    cover: t.album.cover_medium,
    url: t.link,
    preview: t.preview,
    duration: Number(t.duration) || 0,
  }));
}
async function catalog(term) {
  if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
    const response = await fetch("/api/music?q=" + encodeURIComponent(term));
    if (response.status !== 404) return response.json();
  }
  const groups = await Promise.allSettled([
    pagesApple(term),
    pagesDeezer(term),
  ]);
  const errors = [],
    unique = new Map();
  const rows = groups.map((result, i) => {
    const source = ["Apple Music", "Deezer"][i];
    if (result.status === "rejected") {
      errors.push(source + " 暂时不可用");
      return [];
    }
    return result.value
      .map((t) => {
        t.source = source;
        for (const field of ["title", "artist", "album"])
          t[field] = String(t[field] || "");
        for (const field of ["url", "cover", "preview"])
          if (typeof t[field] !== "string" || !t[field].startsWith("https://"))
            t[field] = "";
        return t;
      })
      .filter((t) => t.url && t.title);
  });
  for (let i = 0; i < Math.max(...rows.map((g) => g.length)); i++) {
    for (const group of rows) {
      const t = group[i];
      if (!t) continue;
      const key = [t.title, t.artist]
        .map((v) => v.trim().toLowerCase())
        .join("\n");
      if (!unique.has(key) || (!unique.get(key).preview && t.preview))
        unique.set(key, t);
    }
  }
  return { tracks: Array.from(unique.values()), errors };
}

async function djCatalog(term) {
  const url = new URL("https://api.audius.co/v1/tracks/search");
  url.search = new URLSearchParams({ query: term || "DJ remix", limit: 20 });
  const res = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error("Audius " + res.status);
  const { data } = await res.json();
  const tracks = data
    .filter(
      (t) =>
        t.is_streamable &&
        !t.is_stream_gated &&
        !t.is_unlisted &&
        /^[a-zA-Z0-9]+$/.test(t.id) &&
        t.permalink?.startsWith("/"),
    )
    .map((t) => ({
      title: t.title,
      artist: t.user.name,
      album: t.genre || "DJ",
      duration: Number(t.duration) || 0,
      source: "Audius",
      cover: t.artwork?.["150x150"]?.startsWith("https://")
        ? t.artwork["150x150"]
        : "",
      url: "https://audius.co" + t.permalink,
      preview: "https://api.audius.co/v1/tracks/" + t.id + "/stream",
    }));
  return { tracks, errors: [] };
}
