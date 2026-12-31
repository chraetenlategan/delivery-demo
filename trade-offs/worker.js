// Searches for better plans without freezing the page: first the best plan that is known already, then what a search adds to it.
"use strict";
importScripts("engine.js");

self.onmessage = ({ data: { id, job, turns } }) => {
  if (job.starts && job.starts.length) self.postMessage({ id, plan: Engine.solve({ ...job, turns: 0 }), done: !turns });
  if (turns) self.postMessage({ id, plan: Engine.solve({ ...job, turns }), done: true });
};
