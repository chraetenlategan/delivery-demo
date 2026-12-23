// Hands every request for a page of the program to the Python that runs in the open tab. Nothing leaves the browser.
const home = new URL("./", location.href), app = new URL("app/", home);

addEventListener("install", () => skipWaiting());
addEventListener("activate", (e) => e.waitUntil(clients.claim()));
addEventListener("fetch", (e) => { if (e.request.url.startsWith(app.href)) e.respondWith(answer(e.request)); });

async function answer(request) {
  const tabs = (await clients.matchAll({ type: "window", includeUncontrolled: true })).filter((c) => !c.url.startsWith(app.href) && c.url.startsWith(home.href));
  if (!tabs.length) return request.mode === "navigate" ? Response.redirect(home.href) : new Response("The demonstration is closed.", { status: 503 });
  const url = new URL(request.url);
  const asked = {
    method: request.method, path: decodeURIComponent(url.pathname.slice(app.pathname.length - 1)), query: url.search.slice(1),
    type: request.headers.get("Content-Type"), body: request.method === "GET" || request.method === "HEAD" ? null : new Uint8Array(await request.arrayBuffer()),
  };
  // Only the tab that runs Python answers.
  const { status, headers, body } = await new Promise((done) => {
    for (const tab of tabs) {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }) => done(data);
      tab.postMessage(asked, [port2]);
    }
  });
  const to = headers.find(([name]) => name.toLowerCase() === "location");
  if (to) { // Python thinks it runs on localhost
    const { pathname, search, hash } = new URL(to[1], request.url);
    return Response.redirect(new URL(pathname + search + hash, home), status);
  }
  return new Response(status === 204 || status === 304 ? null : body, { status, headers });
}
