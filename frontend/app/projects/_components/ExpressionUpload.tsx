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
  /** `second` is the other group's file, when two were chosen. */
  onFile: (file: File, second?: File) => void;
  compact?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  function select(files: FileList | null) {
    if (!files?.length) return;
    const chosen = Array.from(files);
    if (chosen.length > 2) {
      setError("Choose one file, or two files to compare two groups.");
      return;
    }
    if (chosen.some(file => !/\.(csv|h5ad)$/i.test(file.name))) {
      setError("Choose expression matrices in CSV or H5AD format.");
      return;
    }
    if (chosen.length === 2 && /\.h5ad$/i.test(chosen[0].name) !== /\.h5ad$/i.test(chosen[1].name)) {
      setError("Use the same file type for both groups.");
      return;
    }
    if (chosen.some(file => file.size > MAX_FILE_SIZE_BYTES)) {
      setError("Each file must be 500 MB or less.");
      return;
    }
    setError("");
    onFile(chosen[0], chosen[1]);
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
          multiple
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
        </span>
      </label>
      {error && <p role="alert" className="mt-3 text-center text-sm text-rose-700">{error}</p>}
    </div>
  );
}
