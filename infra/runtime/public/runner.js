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
    for (const { id, url, required, sha256, bytes } of data.assets) {
      const response = await fetch(url, { credentials: "omit", redirect: "error" });
      if (!response.ok) {
        if (!required) continue;
        send("error", { reason: [401, 403].includes(response.status) ? "expired" : "asset" });
        return;
      }
      assets[id] = protocolVersion === 2
        ? URL.createObjectURL(new Blob([await verifiedBlob(response, sha256, bytes)], { type: response.headers.get("Content-Type") ?? "" }))
        : url;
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
  let entry = data.entry;
  if (protocolVersion === 2) {
    try {
      const response = await fetch(entry, { credentials: "omit", redirect: "error" });
      if (!response.ok) {
        send("error", { reason: [401, 403].includes(response.status) ? "expired" : "load" });
        return;
      }
      entry = URL.createObjectURL(new Blob([await verifiedBlob(response, data.sha256)], { type: "text/javascript" }));
      const policy = document.createElement("meta");
      policy.httpEquiv = "Content-Security-Policy";
      policy.content = "default-src 'none'; script-src blob:; connect-src blob:; img-src blob: data:; media-src blob:; style-src 'unsafe-inline'; frame-src 'none'; form-action 'none'; base-uri 'none'";
      document.head.append(policy);
    } catch {
      send("error", { reason: "load" });
      return;
    }
  }
  const hash = data.sha256.match(/../g).map((value) => String.fromCharCode(Number.parseInt(value, 16)));
  const script = document.createElement("script");
  script.type = "module";
  script.crossOrigin = "anonymous";
  script.integrity = "sha256-" + btoa(hash.join(""));
  script.src = entry;
  script.onerror = async () => {
    let reason = "load";
    try {
      const response = await fetch(entry, { credentials: "omit" });
      if ([401, 403].includes(response.status)) reason = "expired";
    } catch {
      // A failed network request uses the generic load state.
    }
    send("error", { reason });
  };
  document.head.append(script);
}
window.addEventListener("message", startGame);
async function verifiedBlob(response, digest, expectedSize) {
  const bytes = await response.arrayBuffer();
  if (expectedSize !== undefined && bytes.byteLength !== expectedSize) throw new Error("Invalid asset length");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const computed = Array.from(hash, (value) => value.toString(16).padStart(2, "0")).join("");
  if (computed !== digest) throw new Error("Invalid resource digest");
  return bytes;
}
