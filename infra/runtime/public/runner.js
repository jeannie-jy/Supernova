async function startGame(event) {
  const data = event.data;
  const port = event.ports[0];
  if (event.source !== window.parent || !data || data.type !== "start" ||
      event.origin !== data.parentOrigin || !port || typeof data.nonce !== "string" ||
      typeof data.entry !== "string" || !/^[0-9a-f]{64}$/.test(data.sha256) ||
      !Array.isArray(data.assets) || data.assets.some((asset) =>
        !asset || typeof asset.id !== "string" || typeof asset.url !== "string")) return;

  const protocolVersion = data.protocolVersion ?? 1;
  if (protocolVersion !== 1 && protocolVersion !== 2) return;
  window.removeEventListener("message", startGame);
  const send = (type, fields = {}) => port.postMessage({ type, nonce: data.nonce, ...fields });
  const assets = Object.create(null);
  try {
    for (const { id, url, required } of data.assets) {
      const response = await fetch(url, { credentials: "omit" });
      if (!response.ok) {
        if (!required) continue;
        send("error", { reason: [401, 403].includes(response.status) ? "expired" : "asset" });
        return;
      }
      assets[id] = url;
    }
  } catch {
    send("error", { reason: "asset" });
    return;
  }

  const entryName = protocolVersion === 2 ? "supernovaStartCustomGame" : "supernovaStartGame";
  window[entryName] = (start) => {
    delete window[entryName];
    try {
      start(document.querySelector("#game"), assets, {
        ready: () => send("ready"),
        score: (score) => send("score", { score }),
        end: (result) => send("end", { result }),
      });
    } catch {
      send("error", { reason: "load" });
    }
  };
  const hash = data.sha256.match(/../g).map((value) => String.fromCharCode(Number.parseInt(value, 16)));
  const script = document.createElement("script");
  script.type = "module";
  script.crossOrigin = "anonymous";
  script.integrity = "sha256-" + btoa(hash.join(""));
  script.src = data.entry;
  script.onerror = async () => {
    let reason = "load";
    try {
      const response = await fetch(data.entry, { credentials: "omit" });
      if ([401, 403].includes(response.status)) reason = "expired";
    } catch {
      // A failed network request uses the generic load state.
    }
    send("error", { reason });
  };
  document.head.append(script);
}
window.addEventListener("message", startGame);
