function startGame(event) {
  const data = event.data;
  const port = event.ports[0];
  if (event.source !== window.parent || !data || data.type !== "start" ||
      event.origin !== data.parentOrigin || !port || typeof data.nonce !== "string" ||
      typeof data.entry !== "string" || !/^[0-9a-f]{64}$/.test(data.sha256) ||
      !Array.isArray(data.assets) || data.assets.some((asset) =>
        !asset || typeof asset.id !== "string" || typeof asset.url !== "string")) return;

  window.removeEventListener("message", startGame);
  const assets = Object.fromEntries(data.assets.map(({ id, url }) => [id, url]));
  const send = (type, fields = {}) => port.postMessage({ type, nonce: data.nonce, ...fields });

  window.supernovaStartGame = (start) => {
    delete window.supernovaStartGame;
    try {
      start(document.querySelector("#game"), assets, {
        ready: () => send("ready"),
        score: (score) => send("score", { score }),
        end: (result) => send("end", { result }),
      });
    } catch {
      send("error");
    }
  };
  const hash = data.sha256.match(/../g).map((value) => String.fromCharCode(Number.parseInt(value, 16)));
  const script = document.createElement("script");
  script.type = "module";
  script.crossOrigin = "anonymous";
  script.integrity = "sha256-" + btoa(hash.join(""));
  script.src = data.entry;
  script.onerror = () => send("error");
  document.head.append(script);
}
window.addEventListener("message", startGame);
