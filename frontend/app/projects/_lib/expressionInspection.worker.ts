import { inspectExpressionMatrix } from "./matrixStateDetection";

self.onmessage = async (event: MessageEvent<File>) => {
  try {
    self.postMessage({ inspection: await inspectExpressionMatrix(event.data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Could not inspect the expression matrix." });
  }
};
