// Opens the locked program with the visitor's private key, starts it, and shows it.
//
// bundle.bin is locked with a random key (AES-256-GCM). lock.json holds that key once for each visitor, locked so that
// only their private key opens it (ECDH on P-256, HKDF-SHA-256, AES-256-GCM). build.py is the other half of this.
const $ = (id) => document.getElementById(id);
const home = new URL("./", location.href);
const bytes = (hex) => Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));
const base64 = (hex) => btoa(String.fromCharCode(...bytes(hex))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const curve = { name: "ECDH", namedCurve: "P-256" };

const show = (id) => { for (const box of ["form", "wait"]) $(box).hidden = box !== id; };
const stop = (text) => { show("wait"); $("busy").hidden = true; $("say").textContent = text; };

// The visitor's key is kept so that it can be used here again, but not read or copied.
const kept = (mode, use) => new Promise((done) => {
  const open = indexedDB.open("visitor-key", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("keys");
  open.onerror = () => done();
  open.onsuccess = () => {
    const asked = use(open.result.transaction("keys", mode).objectStore("keys"));
    asked.onsuccess = () => done(asked.result);
    asked.onerror = () => done();
  };
});

async function openLock(lock, keys) {
  const from = await crypto.subtle.importKey("raw", bytes("04" + lock.point), curve, false, []);
  for (const key of keys) for (const copy of lock.copies) {
    try {
      const shared = await crypto.subtle.importKey("raw", await crypto.subtle.deriveBits({ name: "ECDH", public: from }, key, 256), "HKDF", false, ["deriveKey"]);
      const wrap = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: bytes(lock.point), info: new TextEncoder().encode("bundle key") },
        shared, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      const content = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(copy.nonce) }, wrap, bytes(copy.key));
      return { key, content: await crypto.subtle.importKey("raw", content, "AES-GCM", false, ["decrypt"]) };
    } catch { /* made for someone else */ }
  }
}

function typed(lock) {
  show("form");
  $("key").focus();
  return new Promise((done) => $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const say = (text) => { $("wrong").textContent = text; $("wrong").hidden = false; };
    const text = $("key").value.toLowerCase().replace(/\s/g, "");
    if (!/^[0-9a-f]{64}$/.test(text)) return say("That is not a complete key. It has 64 letters and digits. Copy the whole message and paste it again.");
    const keys = [];
    for (const { visitor: p } of lock.copies) {
      const jwk = { kty: "EC", crv: "P-256", x: base64(p.slice(0, 64)), y: base64(p.slice(64)), d: base64(text) };
      await crypto.subtle.importKey("jwk", jwk, curve, false, ["deriveBits"]).then((k) => keys.push(k), () => {});
    }
    const opened = await openLock(lock, keys);
    if (!opened) return say("This key does not open this page. Ask for a new one.");
    $("key").value = "";
    kept("readwrite", (store) => store.put(opened.key, "mine"));
    done(opened);
  }));
}

async function run() {
  if (!window.isSecureContext || !navigator.serviceWorker) return stop("This browser can't open the page. Try Chrome, Edge or Safari, and not a private window.");
  const get = async (name) => { const r = await fetch(name, { cache: "no-cache" }); if (!r.ok) throw Error(name); return r; };
  const lock = await (await get("lock.json")).json(), bundle = get("bundle.bin").then((r) => r.arrayBuffer());
  bundle.catch(() => {});
  const mine = await kept("readonly", (store) => store.get("mine"));
  const { content } = (mine && (await openLock(lock, [mine]))) || (await typed(lock));
  show("wait");
  const program = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(lock.nonce) }, content, await bundle);

  await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));

  const worker = new Worker("worker.js", { type: "module" });
  const app = new URL("app/", home);
  navigator.serviceWorker.addEventListener("message", ({ data, ports }) => worker.postMessage(data, [...ports, ...(data.body ? [data.body.buffer] : [])]));
  navigator.serviceWorker.startMessages();
  worker.onerror = () => stop("The page could not start. Reload it, or try another browser.");
  worker.onmessage = ({ data }) => {
    if (data.say) $("say").textContent = data.say;
    if (data.failed) { console.error(data.failed); stop("The page could not start. Reload it, or try another browser."); }
    if (data.ready) {
      const frame = document.createElement("iframe");
      const last = sessionStorage.getItem("page"); // reloading stays on the same screen
      frame.src = last?.startsWith(app.href) ? last : app.href;
      frame.addEventListener("load", () => {
        document.title = frame.contentDocument?.title || document.title;
        sessionStorage.setItem("page", frame.contentWindow.location.href);
      });
      document.body.append(frame);
      show("");
    }
  };
  worker.postMessage({ bundle: program, prefix: app.pathname.replace(/\/$/, "") }, [program]);
}

// Two tabs would overwrite each other's work, so only one runs the program.
if (!navigator.locks) run().catch(() => stop("The page could not be downloaded. Check the connection and reload it."));
else navigator.locks.request("program", { ifAvailable: true }, async (free) => {
  if (!free) return stop("This page is already open in another tab.");
  await run().catch((e) => { console.error(e); stop("The page could not be downloaded. Check the connection and reload it."); });
  await new Promise(() => {}); // until this tab closes
});
