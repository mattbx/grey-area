// run-ending.ts - why Grey Area is going, when the run script says: "stop" or "restart".
//
// A stop and a restart both drop matron's link and the face server at once, so the page can't
// tell them apart by itself. The face server says which just before it goes
// (grey-area/mac/face-server.py), as a "run" event on the streams the page already holds: the
// grid's and the arc's (grid.ts, arc.ts). Only when the server has no virtual grid or arc, so
// neither stream is open, does face.ts open /api/run/events for it alone. Each open stream
// takes one of the browser's six connections to the server, so a third one for every page
// would leave two tabs with none for anything else.

export type Ending = "stop" | "restart";

const listeners = new Set<(why: Ending) => void>();

/** calls back each time the server says why it is going; returns an unsubscribe */
export function onEnding(l: (why: Ending) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** listen for the server's "run" event on an EventSource */
export function listenForEnding(es: EventSource) {
  es.addEventListener("run", (e) => {
    try {
      const why = JSON.parse((e as MessageEvent).data).run;
      if (why === "stop" || why === "restart") for (const l of listeners) l(why);
    } catch {
      /* not ours */
    }
  });
}
