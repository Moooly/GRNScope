import { inspectExpressionMatrix, type ExpressionMatrixInspection } from "./matrixStateDetection";

export function inspectExpressionFile(file: File, signal: AbortSignal): Promise<ExpressionMatrixInspection> {
  signal.throwIfAborted();
  if (typeof Worker === "undefined") return inspectExpressionMatrix(file, signal);
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./expressionInspection.worker.ts", import.meta.url), { type: "module" });
    } catch {
      resolve(inspectExpressionMatrix(file, signal));
      return;
    }
    const stop = () => {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      stop();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => {
      stop();
      if (data.inspection) resolve(data.inspection);
      else reject(new Error(data.error));
    };
    worker.onerror = () => {
      stop();
      // Restricted browser policies may prevent a worker script from loading.
      resolve(inspectExpressionMatrix(file, signal));
    };
    worker.postMessage(file);
  });
}
