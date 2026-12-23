// Python, with the program in it. Its files are kept in this browser's own storage.
import { loadPyodide } from "./python/pyodide.mjs";

let ready, saving = Promise.resolve();

async function start({ bundle, prefix }) {
  const say = (text) => postMessage({ say: text });
  say("Starting Python…");
  const python = await loadPyodide({ indexURL: new URL("./python/", import.meta.url).href });
  const { FS } = python;
  python.unpackArchive(bundle, "zip", { extractDir: "/program" });
  FS.mkdirTree("/kept");
  FS.mount(FS.filesystems.IDBFS, {}, "/kept");
  const sync = (load) => new Promise((done, fail) => FS.syncfs(load, (e) => (e ? fail(e) : done())));
  await sync(true).catch(() => say("This browser doesn't keep files, so changes are lost when you close it."));
  const solve = new Function(FS.readFile("/program/solver.js", { encoding: "utf8" }) + "; return solve;")();
  python.runPython("import sys; sys.path.insert(0, '/program')");
  const program = python.pyimport("boot");
  say("Preparing five weeks of made-up deliveries. This takes longest the first time each day…");
  await new Promise((r) => setTimeout(r)); // let the message out before Python takes over
  program.start((question) => JSON.stringify(solve(JSON.parse(question))), "/kept", prefix);
  const keep = () => { saving = saving.then(() => sync(false)).catch(() => {}); return saving; };
  await keep();
  postMessage({ ready: true });
  return ({ method, path, query, type, body }, port) => {
    let answer;
    try {
      const found = program.ask(method, path, query, type, body);
      answer = { status: found.get(0), headers: found.get(1).toJs(), body: found.get(2).toJs() };
      found.destroy();
    } catch (e) {
      answer = { status: 500, headers: [["Content-Type", "text/plain"]], body: new TextEncoder().encode(`Something went wrong. Reload the page.\n\n${e}`) };
    }
    port.postMessage(answer, [answer.body.buffer]);
    if (method === "POST") keep();
  };
}

addEventListener("message", async ({ data, ports }) => {
  if (data.bundle) {
    ready = start(data);
    ready.catch((e) => postMessage({ failed: String(e) }));
  } else (await ready)(data, ports[0]);
});
