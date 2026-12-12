import { useState, type DragEvent } from "react";
import { MAX_FILE_SIZE_BYTES } from "../_lib/uploadLimits";

function allowDrop(event: DragEvent<HTMLLabelElement>) {
  event.preventDefault();
  event.stopPropagation();
}

export default function ExpressionUpload({
  onFile,
  compact = false,
}: {
  onFile: (file: File) => void;
  compact?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  function select(files: FileList | null) {
    if (!files?.length) return;
    if (files.length !== 1 || !/\.(csv|h5ad)$/i.test(files[0].name)) {
      setError("Choose one expression matrix in CSV or H5AD format.");
      return;
    }
    if (files[0].size > MAX_FILE_SIZE_BYTES) {
      setError("Choose a file of 500 MB or less.");
      return;
    }
    setError("");
    onFile(files[0]);
  }

  return (
    <div>
      <label
        className={`relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 text-center transition-colors
          ${compact ? "min-h-40 py-5" : "min-h-64 py-10 sm:min-h-72"}
          ${dragging ? "border-brand bg-brand-soft" : "border-brand/35 bg-white hover:border-brand hover:bg-brand-tint"}`}
        onDragEnter={event => { allowDrop(event); setDragging(true); }}
        onDragOver={allowDrop}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          allowDrop(event);
          setDragging(false);
          select(event.dataTransfer.files);
        }}
      >
        <input
          type="file"
          accept=".csv,.h5ad,text/csv,application/x-h5ad"
          aria-label="Expression matrix file, CSV or H5AD"
          className="sr-only"
          onChange={event => {
            select(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
        <span className={`pointer-events-none grid place-items-center rounded-2xl bg-brand-soft text-brand ${compact ? "size-11" : "size-14"}`}>
          <svg viewBox="0 0 24 24" fill="none" className={compact ? "size-5" : "size-7"} aria-hidden="true">
            <path d="M12 15V4m0 0 4 4m-4-4-4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className={`pointer-events-none font-bold tracking-tight text-ink ${compact ? "mt-3 text-base" : "mt-5 text-xl sm:text-2xl"}`}>
          {dragging ? "Drop to add your matrix" : "Upload an expression matrix"}
        </span>
        <span className="pointer-events-none mt-2 text-sm text-slate-600">
          <span className="hidden pointer-fine:inline">Drop your file here or </span>
          <span className="font-semibold text-brand underline underline-offset-4 pointer-coarse:capitalize">choose a file</span>
        </span>
        <span className="pointer-events-none mt-2 text-xs leading-5 text-slate-500">
          CSV or H5AD · Up to 500 MB
          {compact && <span className="block">CSV rows are genes and columns are cells.</span>}
        </span>
      </label>
      {error && <p role="alert" className="mt-3 text-center text-sm text-rose-700">{error}</p>}
    </div>
  );
}
