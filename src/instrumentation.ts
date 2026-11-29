export async function register() {
  // Must be a positive check so the bundler drops the Node-only import from the edge build.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startNode } = await import("./instrumentation-node");
    startNode();
  }
}
