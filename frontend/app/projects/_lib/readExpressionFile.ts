import { apiFetch } from "../../_lib/clientIdentity";
import type { CellLabels } from "./cellLabels";
import type { GroupFile } from "./groupFiles";
import { inspectExpressionFile } from "./inspectExpressionFile";
import type { ExpressionMatrixInspection, ExpressionMatrixOption, MatrixStateDetection } from "./matrixStateDetection";
import { MAX_FILE_SIZE_BYTES } from "./uploadLimits";

type H5ADDetection = {
  detected_state: MatrixStateDetection["detectedState"];
  confidence: MatrixStateDetection["confidence"];
  reasons: string[];
};

type H5ADInspectionPayload = {
  ok?: boolean;
  errors?: string[];
  selected_matrix?: string;
  gene_count?: number;
  cell_count?: number;
  gene_names?: string[];
  detection?: H5ADDetection;
  matrices?: Array<{
    key: string;
    label: string;
    gene_count: number;
    cell_count: number;
    gene_names: string[];
    detection: H5ADDetection;
    default?: boolean;
  }>;
  cell_labels?: CellLabels | null;
  cell_id_sample?: string[];
};

/** Read a CSV in the browser, or an AnnData file on the server. */
export async function inspectAnyExpression(file: File, signal: AbortSignal, apiBase: string): Promise<ExpressionMatrixInspection> {
  if (!file.name.toLowerCase().endsWith(".h5ad")) return inspectExpressionFile(file, signal);

  const formData = new FormData();
  formData.append("expression_matrix", file);
  const response = await apiFetch(`${apiBase}/uploads/inspect-expression`, { method: "POST", body: formData, signal });
  const payload = (await response.json()) as H5ADInspectionPayload;
  if (!response.ok || !payload.ok) {
    throw new Error(payload.errors?.length ? payload.errors.join("\n") : "AnnData inspection failed.");
  }
  const matrices: ExpressionMatrixOption[] = (payload.matrices ?? []).map((matrix) => ({
    key: matrix.key,
    label: matrix.label,
    geneCount: matrix.gene_count,
    cellCount: matrix.cell_count,
    geneNames: matrix.gene_names,
    detection: {
      detectedState: matrix.detection.detected_state,
      confidence: matrix.detection.confidence,
      reasons: matrix.detection.reasons,
    },
    default: matrix.default,
  }));
  const selectedKey = payload.selected_matrix ?? matrices[0]?.key ?? "X";
  const selected = matrices.find((matrix) => matrix.key === selectedKey);
  if (!selected) throw new Error("AnnData did not expose a usable expression matrix.");
  return {
    label: `${selected.geneCount.toLocaleString()} genes × ${selected.cellCount.toLocaleString()} cells`,
    format: "h5ad",
    geneCount: selected.geneCount,
    cellCount: selected.cellCount,
    geneNames: selected.geneNames,
    detection: selected.detection,
    selectedMatrix: selected.key,
    matrices,
    cellLabels: payload.cell_labels,
    cellIdSample: payload.cell_id_sample,
  };
}

/** Read the second group's file. AnnData files must have the matrix chosen for the first. */
export async function inspectGroupFile(file: File, matrixKey: string, apiBase: string): Promise<GroupFile> {
  if (!/\.(csv|h5ad)$/i.test(file.name)) throw new Error("Choose a CSV or AnnData (.h5ad) file.");
  if (file.size > MAX_FILE_SIZE_BYTES) throw new Error("This file is larger than 500 MB.");
  const found = await inspectAnyExpression(file, new AbortController().signal, apiBase);
  const matrix = found.matrices ? found.matrices.find(option => option.key === matrixKey) : found;
  if (!matrix) throw new Error(`This file does not have the matrix you chose for the first group (${matrixKey.replace(/^layer:/, "")}).`);
  return {
    file, format: found.format ?? "csv", geneCount: matrix.geneCount, cellCount: matrix.cellCount,
    geneNames: matrix.geneNames.length === matrix.geneCount ? matrix.geneNames : null,
    detection: matrix.detection, labels: found.cellLabels ?? null,
  };
}
