import { runEvolutionaryReconstruction } from "./evolution-solver.js";

self.addEventListener("message", event => {
  const payload = event.data || {};
  if (payload.type !== "run") return;
  try {
    const result = runEvolutionaryReconstruction(
      payload.graph, payload.climate, payload.mesh, payload.options || {},
      progress => self.postMessage({ type: "progress", progress })
    );
    self.postMessage({ type: "complete", result });
  } catch (error) {
    self.postMessage({
      type: "failure",
      error: { name: error?.name || "Error", message: error?.message || String(error) }
    });
  }
});
