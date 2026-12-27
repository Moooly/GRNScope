"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  comparisonPayload, isLabelTable, LABELS_EXAMPLE, MAX_LABEL_BYTES, orderedPair, readCellLabels, readExpressionCellIds, suggestDetails,
  suggestSelection, summarizeSelection, type CellLabels, type ComparisonSelection,
} from "../_lib/cellLabels";
import { formatFileNameForDisplay } from "../_lib/formatFileName";
import { GROUP_COLORS } from "../_lib/groupColors";
import {
  distinctCellIds, FILE_GROUP_COLUMN, filesPayload, groupFilesProblem, joinFileLabels, parseLabelsOfFiles,
  sharedGeneCount, suggestGroupNames, type GroupFile,
} from "../_lib/groupFiles";

/** Groups that are labels on the cells of the project's own matrix. */
type LabelDraft = { source: "csv" | "h5ad"; file: File | null; labels: CellLabels; selection: ComparisonSelection };
const messageOf = (reason: unknown) => reason instanceof Error ? reason.message : "This file could not be read.";

/** Two groups that arrive as two files. The project's matrix is the first. */
function useGroupFiles(first: GroupFile | null, inspect: (file: File) => Promise<GroupFile>) {
  const [second, setSecond] = useState<GroupFile | null>(null);
  const [names, setNames] = useState<[string, string]>(["", ""]);
  const [firstIsReference, setFirstIsReference] = useState(true);
  const [ids, setIds] = useState<[string[], string[]] | null>(null);
  const [labelFile, setLabelFile] = useState<{ file: File; text: string } | null>(null);
  const [details, setDetails] = useState<Partial<ComparisonSelection>>({});
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  // Only the newest choice may fill in the form.
  const request = useRef(0);
  const firstFile = first?.file ?? null;

  const clear = () => {
    request.current += 1;
    setSecond(null);
    setIds(null);
    setLabelFile(null);
    setDetails({});
    setReading(false);
    setError("");
  };
  const run = async (work: (current: () => boolean) => Promise<void>) => {
    const own = ++request.current;
    const current = () => own === request.current;
    setReading(true);
    setError("");
    try {
      await work(current);
    } catch (reason) {
      if (current()) setError(messageOf(reason));
    } finally {
      if (current()) setReading(false);
    }
  };

  const tidy = useMemo<[string, string]>(() => [names[0].trim(), names[1].trim()], [names]);
  const repeated = useMemo(() => {
    if (!ids) return false;
    const seen = new Set(ids[0]);
    return ids[1].some(id => seen.has(id));
  }, [ids]);
  // Names are part of the cell IDs only when barcodes repeat.
  const idNames = repeated ? tidy.join("\n") : "";
  const csv = useMemo(() => {
    if (!labelFile || !ids) return { parts: null, problem: null };
    try {
      return { parts: parseLabelsOfFiles(labelFile.text, distinctCellIds(ids, idNames.split("\n") as [string, string])), problem: null };
    } catch (reason) {
      return { parts: null, problem: messageOf(reason) };
    }
  }, [labelFile, ids, idNames]);
  const labels = useMemo(() => first && second
    ? joinFileLabels(tidy, [first.cellCount, second.cellCount], first.format === "h5ad" ? [first.labels, second.labels] : csv.parts ?? [null, null])
    : null, [first, second, tidy, csv]);
  const shared = useMemo(() => first && second ? sharedGeneCount(first, second) : null, [first, second]);

  const selection = useMemo<ComparisonSelection | null>(() => {
    if (!labels) return null;
    const [groupA, groupB] = firstIsReference ? tidy : [tidy[1], tidy[0]];
    const groups = { groupColumn: FILE_GROUP_COLUMN, groupA, groupB };
    return { ...suggestDetails(labels, groups), ...details, ...groups };
  }, [labels, tidy, firstIsReference, details]);
  const problem = !first || !second || !labels || !selection ? "Add the second group’s file, or remove it."
    : groupFilesProblem(first, second, tidy, shared) ?? csv.problem ?? summarizeSelection(labels, selection).problem;

  return {
    first, second, names, firstIsReference, labels, selection, problem, reading, error, shared, repeated,
    labelFile: labelFile?.file ?? null, clear,
    chooseSecond: (file: File) => run(async current => {
      if (!firstFile) return;
      const found = await inspect(file);
      const cells = found.format === "csv" && first?.format === "csv"
        ? await Promise.all([readExpressionCellIds(firstFile), readExpressionCellIds(file)]) : null;
      if (!current()) return;
      const suggested = suggestGroupNames(firstFile.name, file.name);
      setSecond(found);
      setIds(cells);
      setNames(suggested);
      setFirstIsReference(orderedPair(suggested)[0] === suggested[0]);
      setLabelFile(null);
      setDetails({});
    }),
    chooseLabels: (file: File) => run(async current => {
      if (!/\.csv$/i.test(file.name)) throw new Error("Choose a CSV file.");
      if (file.size > MAX_LABEL_BYTES) throw new Error("This file is larger than 100 MB. Keep only the label columns.");
      const text = await file.text();
      if (!current()) return;
      setLabelFile({ file, text });
      setDetails({});
    }),
    removeLabels() {
      setLabelFile(null);
      setDetails({});
    },
    rename: (index: 0 | 1, name: string) => setNames(current => index ? [current[0], name] : [name, current[1]]),
    swap: () => setFirstIsReference(current => !current),
    select: (change: Partial<ComparisonSelection>) => setDetails(current => ({ ...current, ...change })),
  };
}

/** Everything the new project form needs to know about the comparison. */
export function useGroupComparison({ expressionFile, matrix, matrixLabels, cellIdSample, sampleLabels = null, secondFile = null, inspect }: {
  expressionFile: File | null;
  /** What is known about the project's matrix, once it has been read. */
  matrix: GroupFile | null;
  matrixLabels: CellLabels | null;
  cellIdSample: string[] | null;
  sampleLabels?: File | null;
  /** The other group's file, when both were added together. */
  secondFile?: File | null;
  inspect: (file: File) => Promise<GroupFile>;
}) {
  const [draft, setDraft] = useState<LabelDraft | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const files = useGroupFiles(matrix, inspect);
  const request = useRef(0);

  const clear = () => {
    request.current += 1;
    setDraft(null);
    setReading(false);
    setError("");
    files.clear();
  };
  // Groups belong to one matrix. A new matrix starts over.
  useEffect(() => {
    clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expressionFile]);

  /** Take the other group's matrix or a table of labels, whichever this is. */
  const addFile = async (file: File) => {
    const own = ++request.current;
    setReading(true);
    setError("");
    try {
      const cells = expressionFile && /\.csv$/i.test(expressionFile.name) ? await readExpressionCellIds(expressionFile) : null;
      // An AnnData matrix pairs only with another one, so a CSV beside it holds labels.
      const isLabels = /\.csv$/i.test(file.name) && (!cells || await isLabelTable(file, cells));
      const labels = isLabels ? (await readCellLabels(file, expressionFile, cellIdSample)).labels : null;
      if (own !== request.current) return;
      if (labels) {
        files.clear();
        setDraft({ source: "csv", file, labels, selection: suggestSelection(labels) });
      } else {
        setDraft(null);
        void files.chooseSecond(file);
      }
    } catch (reason) {
      if (own === request.current) setError(messageOf(reason));
    } finally {
      if (own === request.current) setReading(false);
    }
  };
  // The two-group sample brings its own labels. This runs after the reset above.
  useEffect(() => {
    if (sampleLabels) void addFile(sampleLabels);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expressionFile, sampleLabels]);
  // Both groups were added together: read the second once the first is known.
  const matrixReady = matrix !== null;
  useEffect(() => {
    if (secondFile && matrixReady) void files.chooseSecond(secondFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expressionFile, secondFile, matrixReady]);

  const selection = files.second ? files.selection : draft?.selection ?? null;
  const busy = reading || files.reading;
  const failure = error || files.error;
  return {
    draft, files, matrixLabels, addFile, clear, reading: busy, error: failure,
    enabled: selection !== null, ready: matrixReady, isCsv: matrix?.format !== "h5ad", cellCount: matrix?.cellCount ?? null,
    /** Use a column of the AnnData file as the groups. */
    useColumn(name: string) {
      const column = matrixLabels?.columns.find(item => item.name === name);
      if (!matrixLabels || !column) return;
      setError("");
      const [groupA, groupB] = orderedPair(column.levels);
      setDraft({ source: "h5ad", file: null, labels: matrixLabels, selection: suggestDetails(matrixLabels, { groupColumn: name, groupA, groupB }) });
    },
    select(change: Partial<ComparisonSelection>) {
      setDraft(current => current && { ...current, selection: { ...current.selection, ...change } });
    },
    /** Why the analysis cannot start yet, if this form is the reason. */
    hint: busy ? "Reading the group file…"
      : files.second ? files.problem
      : draft ? summarizeSelection(draft.labels, draft.selection).problem
      : failure ? "The group file could not be used. Replace or remove it." : null,
    /** Names of the groups, empty while there are none yet, or null when nothing is compared. */
    summary: selection ? `${selection.groupA || "?"} vs ${selection.groupB || "?"}` : busy || failure ? "" : null,
    /** What to send, or null when no groups are compared. */
    submission: files.second && files.selection ? {
      payload: filesPayload(files.selection, files.firstIsReference,
        files.labelFile ? "csv" : files.second.format === "h5ad" && (files.selection.donorColumn || files.selection.cellTypeColumn) ? "h5ad" : null),
      labelsFile: files.labelFile, secondFile: files.second.file,
    } : draft ? { payload: comparisonPayload(draft.source, draft.selection), labelsFile: draft.file, secondFile: null } : null,
  };
}

const selectClass =
  "h-10 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-sm font-medium text-slate-900 transition hover:border-slate-400 focus:border-brand max-sm:h-11";
const textButton = "cursor-pointer text-xs font-semibold text-brand transition hover:text-brand-strong max-sm:min-h-11";

function Field({ label, hint, color, children }: { label: string; hint?: string; color?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-xs font-semibold text-slate-700">
        {color ? <span aria-hidden="true" className="mr-1.5 inline-block size-2.5 rounded-full" style={{ backgroundColor: color }} /> : null}
        {label}{hint ? <span className="font-normal text-slate-500"> · {hint}</span> : null}
      </span>
      <span className="relative block">
        {children}
        <svg viewBox="0 0 16 16" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
      </span>
    </label>
  );
}

function ChooseFile({ children, className, onFile, label = "Cell labels CSV", accept = ".csv,text/csv" }: {
  children: ReactNode; className: string; onFile: (file: File) => void; label?: string; accept?: string;
}) {
  return (
    <label className={className}>
      {children}
      <input
        type="file"
        accept={accept}
        aria-label={label}
        className="sr-only"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          if (file) onFile(file);
          event.currentTarget.value = "";
        }}
      />
    </label>
  );
}

function Example() {
  const rows = LABELS_EXAMPLE.trim().split("\n").map(line => line.split(","));
  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[22rem] text-left text-xs">
          <thead className="text-slate-900"><tr>{rows[0].map(name => <th key={name} className="py-1 pr-4 font-semibold">{name}</th>)}</tr></thead>
          <tbody className="text-slate-600">{rows.slice(1).map(row => <tr key={row[0]} className="border-t border-slate-100">{row.map(value => <td key={value} className="py-1 pr-4">{value}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-500">
        Column names are up to you. Cell IDs must match your matrix. Donor and cell type are optional.{" "}
        <a className="font-semibold text-brand hover:text-brand-strong" download="cell_labels_example.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(LABELS_EXAMPLE)}`}>Download example</a>
      </p>
    </div>
  );
}

const DESIGN_MESSAGES = {
  paired: ["good", "Enough donors to test which differences are reliable."],
  unpaired: ["good", "Enough donors to test which differences are reliable."],
  few: ["note", "Reliability can’t be tested. It needs 3 donors per group, with 10 cells each."],
  none: ["note", "Reliability can’t be tested without donors."],
} as const;

type Summary = ReturnType<typeof summarizeSelection>;

function DetailFields({ labels, selection, onSelect }: {
  labels: CellLabels; selection: ComparisonSelection; onSelect: (change: Partial<ComparisonSelection>) => void;
}) {
  const others = (names: string[]) => labels.columns.filter(column => !names.includes(column.name));
  return (
    <>
      <Field label="Cells to compare">
        <select className={selectClass} value={selection.cellTypeColumn ? JSON.stringify([selection.cellTypeColumn, selection.cellType]) : ""} onChange={event => {
          const [cellTypeColumn, cellType] = event.target.value ? JSON.parse(event.target.value) as [string, string] : ["", ""];
          onSelect({ cellTypeColumn, cellType });
        }}>
          <option value="">All cells</option>
          {others([selection.groupColumn, selection.donorColumn]).filter(column => column.levels.length > 1 || column.name === selection.cellTypeColumn).map(column => (
            <optgroup key={column.name} label={column.name}>
              {column.levels.map(name => <option key={name} value={JSON.stringify([column.name, name])}>{name}</option>)}
            </optgroup>
          ))}
        </select>
      </Field>
      <Field label="Donors are in" hint="people or animals">
        <select className={selectClass} value={selection.donorColumn} onChange={event => onSelect({ donorColumn: event.target.value })}>
          <option value="">Not available</option>
          {others([selection.groupColumn, selection.cellTypeColumn]).map(column => <option key={column.name} value={column.name}>{column.name}</option>)}
        </select>
      </Field>
    </>
  );
}

function Verdict({ summary, problem = summary.problem, noDonors }: { summary: Summary; problem?: string | null; noDonors?: string }) {
  const [tone, text] = problem ? ["bad", problem] : DESIGN_MESSAGES[summary.design];
  return (
    <p role="status" className={`mt-4 flex gap-2.5 rounded-xl px-3.5 py-3 text-sm leading-5 ${tone === "good" ? "bg-emerald-50 text-emerald-900" : tone === "bad" ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-900"}`}>
      <svg viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {tone === "good" ? <path d="m3 8.5 3.2 3.2L13 5" /> : <path d="M8 4.5v4.2M8 11.5v.1M8 1.6 14.6 13.6H1.4z" />}
      </svg>
      <span>{!problem && summary.design === "none" && noDonors ? noDonors : text}</span>
    </p>
  );
}

function Notes({ labels, selection, summary, total, methods }: {
  labels: CellLabels; selection: ComparisonSelection; summary: Summary; total: number | null; methods: string[];
}) {
  const used = summary.a.cells + summary.b.cells;
  return (
    <p className="mt-3 text-xs leading-5 text-slate-600">
      {total && used < total ? `Uses only these ${used.toLocaleString()} cells. ` : ""}
      {selection.cellTypeColumn || !labels.columns.some(column => column.levels.length > 1 && /cell.?type|cluster/i.test(column.name)) || /cell.?type|cluster/i.test(selection.groupColumn) ? "" : "Choosing one cell type gives a clearer comparison. "}
      {methods.length ? `Each dataset gets its own results, so the analysis takes longer. Differential uses ${new Intl.ListFormat("en-GB").format(methods)}.` : ""}
    </p>
  );
}

const pillButton = "cursor-pointer rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-brand transition focus-within:outline-2 focus-within:outline-brand hover:border-brand hover:bg-brand-soft";

/** One expression file per group. */
function SeparateFiles({ state, methods }: { state: ReturnType<typeof useGroupFiles>; methods: string[] }) {
  const { first, second, names, labels, selection } = state;
  if (!first || !second || !labels || !selection) return null;
  const isCsv = first.format === "csv";
  const accept = isCsv ? ".csv,text/csv" : ".h5ad";
  const summary = summarizeSelection(labels, selection);
  const order: (0 | 1)[] = state.firstIsReference ? [0, 1] : [1, 0];
  const example = `${names[0].trim() || "group"}:AAACCTG-1`;
  return (
    <>
      <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
        {order.map((index, position) => {
          const side = position ? "b" : "a";
          const file = index ? second : first;
          return (
            <div key={index} className="rounded-xl border border-slate-200 bg-white p-3">
              <label className="block min-w-0">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  <span aria-hidden="true" className="mr-1.5 inline-block size-2.5 rounded-full" style={{ backgroundColor: GROUP_COLORS[side] }} />
                  {position ? "Compared with it" : "Reference group"}
                </span>
                <input value={names[index]} maxLength={40} placeholder="Name this group" onChange={event => state.rename(index, event.target.value)}
                  className="h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 transition hover:border-slate-400 focus:border-brand max-sm:h-11" />
              </label>
              <p className="mt-2 text-xs tabular-nums text-slate-600">
                <strong className="text-sm text-slate-900">{summary[side].cells.toLocaleString()}</strong> cells
                {selection.donorColumn ? <> · <strong className="text-sm text-slate-900">{summary[side].donors}</strong> {summary[side].donors === 1 ? "donor" : "donors"}</> : null}
              </p>
              <p className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="min-w-0 truncate" title={file.file.name}>{formatFileNameForDisplay(file.file.name, 26)}</span>
                {index ? <ChooseFile onFile={state.chooseSecond} accept={accept} label="Expression matrix of the second group" className={`${textButton} inline-flex shrink-0 items-center`}>Replace</ChooseFile> : null}
              </p>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-slate-600">
        <span>{state.shared !== null ? `Uses the ${state.shared.toLocaleString()} genes in both files. ` : ""}Normalize both the same way.</span>
        <button type="button" className={textButton} onClick={state.swap}>Swap groups</button>
      </div>
      {isCsv ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
          <p className="max-w-md text-xs leading-5 text-slate-600">
            {state.labelFile ? <>Donors from <span className="font-semibold text-slate-800">{formatFileNameForDisplay(state.labelFile.name, 36)}</span></> : <>
              <span className="font-semibold text-slate-700">Donors</span> · optional CSV with cell ID and donor
            </>}
            {state.repeated ? `. Some cell IDs repeat, so write them like ${example}` : ""}
          </p>
          <span className="flex items-center gap-4">
            <ChooseFile onFile={state.chooseLabels} label="Donor labels CSV" className={state.labelFile ? `${textButton} inline-flex items-center` : pillButton}>{state.labelFile ? "Replace" : "Choose CSV"}</ChooseFile>
            {state.labelFile ? <button type="button" className={textButton} onClick={state.removeLabels}>Remove</button> : null}
          </span>
        </div>
      ) : null}
      {labels.columns.length > 1 ? (
        <div className="mt-4 grid gap-x-3 gap-y-4 sm:grid-cols-2"><DetailFields labels={labels} selection={selection} onSelect={state.select} /></div>
      ) : null}
      {state.reading ? <p role="status" className="mt-4 text-sm text-slate-700">Reading file…</p>
        : <Verdict summary={summary} problem={state.problem} noDonors={labels.columns.length > 1 ? undefined
          : isCsv ? "Reliability can’t be tested without donors."
            : "Reliability can’t be tested. Your files share no donor column."} />}
      {!state.problem ? <Notes labels={labels} selection={selection} summary={summary} total={first.cellCount + second.cellCount} methods={methods} /> : null}
    </>
  );
}

/** One place for any file that describes the groups. */
function GroupUpload({ onFile, isCsv, busy }: { onFile: (file: File) => void; isCsv: boolean; busy: boolean }) {
  const [dragging, setDragging] = useState(false);
  return (
    <label
      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors focus-within:outline-2 focus-within:outline-brand ${dragging ? "border-brand bg-brand-soft" : "border-brand/35 hover:border-brand hover:bg-brand-tint"}`}
      onDragOver={event => { event.preventDefault(); event.stopPropagation(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault();
        event.stopPropagation();
        setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file) onFile(file);
      }}
    >
      <span className="pointer-events-none text-sm font-semibold text-brand underline underline-offset-4">{busy ? "Reading file…" : "Add a file"}</span>
      <span className="pointer-events-none mt-1.5 text-xs leading-5 text-slate-600">
        {isCsv ? "The other group’s matrix, or a CSV with each cell’s group" : "The other group’s AnnData file, or a CSV with each cell’s group"}
      </span>
      <input type="file" accept=".csv,.h5ad,text/csv" aria-label="File of the other group, or cell labels" className="sr-only" onChange={event => {
        const file = event.currentTarget.files?.[0];
        if (file) onFile(file);
        event.currentTarget.value = "";
      }} />
    </label>
  );
}

function LabelledGroups({ draft, state, methods }: { draft: LabelDraft; state: ReturnType<typeof useGroupComparison>; methods: string[] }) {
  const { labels, selection } = draft;
  const summary = summarizeSelection(labels, selection);
  const groups = labels.columns.find(column => column.name === selection.groupColumn)?.levels ?? [];
  return (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-slate-600">
                <span>
                  Labels from <span className="font-semibold text-slate-800">{draft.file ? formatFileNameForDisplay(draft.file.name, 36) : "your AnnData file"}</span>
                </span>
                <span className="flex items-center gap-4">
                  {draft.file ? <ChooseFile onFile={state.addFile} className={`${textButton} inline-flex items-center`}>Replace</ChooseFile> : null}
                </span>
              </div>
              <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label="Groups are in">
                    <select className={selectClass} value={selection.groupColumn} onChange={event => {
                      const name = event.target.value;
                      const [groupA, groupB] = orderedPair(labels.columns.find(column => column.name === name)?.levels ?? []);
                      state.select({
                        groupColumn: name, groupA, groupB,
                        ...(selection.donorColumn === name ? { donorColumn: "" } : {}),
                        ...(selection.cellTypeColumn === name ? { cellTypeColumn: "", cellType: "" } : {}),
                      });
                    }}>
                      {labels.columns.filter(column => column.levels.length > 1 || column.name === selection.groupColumn).map(column => (
                        <option key={column.name} value={column.name}>{column.name}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                {(["a", "b"] as const).map(side => {
                  const key = side === "a" ? "groupA" : "groupB";
                  const other = side === "a" ? selection.groupB : selection.groupA;
                  return (
                    <div key={side} className="rounded-xl border border-slate-200 bg-white p-3">
                      <Field label={side === "a" ? "Reference group" : "Compared with it"} color={GROUP_COLORS[side]}>
                        <select className={selectClass} value={selection[key]} onChange={event => {
                          const value = event.target.value;
                          // Picking the other group's value swaps the two.
                          state.select(value === other ? { groupA: selection.groupB, groupB: selection.groupA } : { [key]: value });
                        }}>
                          {groups.map(name => <option key={name} value={name}>{name}</option>)}
                        </select>
                      </Field>
                      <p className="mt-2 text-xs tabular-nums text-slate-600">
                        <strong className="text-sm text-slate-900">{summary[side].cells.toLocaleString()}</strong> cells
                        {selection.donorColumn ? <> · <strong className="text-sm text-slate-900">{summary[side].donors}</strong> {summary[side].donors === 1 ? "donor" : "donors"}</> : null}
                      </p>
                    </div>
                  );
                })}
                <DetailFields labels={labels} selection={selection} onSelect={state.select} />
              </div>
              <Verdict summary={summary} />
              {!summary.problem ? <Notes labels={labels} selection={selection} summary={summary} total={state.cellCount} methods={methods} /> : null}
            </>
  );
}

export default function CompareGroupsField({ state, methods, onLoadSample }: {
  state: ReturnType<typeof useGroupComparison>;
  /** Names of the selected methods that can compare groups. */
  methods: string[];
  onLoadSample: () => void;
}) {
  const [showExample, setShowExample] = useState(false);
  const { draft, files, matrixLabels } = state;
  const columns = matrixLabels?.columns.filter(column => column.levels.length > 1) ?? [];
  return (
    <>
      {files.second ? <SeparateFiles state={files} methods={methods} /> : draft ? <LabelledGroups draft={draft} state={state} methods={methods} /> : (
        <>
          {columns.length ? (
            <>
              <Field label="Groups are in">
                <select className={selectClass} value="" onChange={event => state.useColumn(event.target.value)}>
                  <option value="" disabled>Choose a column of your file</option>
                  {columns.map(column => <option key={column.name} value={column.name}>{column.name}</option>)}
                </select>
              </Field>
              <p className="my-3 text-center text-xs text-slate-500">or</p>
            </>
          ) : null}
          <GroupUpload onFile={state.addFile} isCsv={state.isCsv} busy={state.reading} />
          <div className="mt-2 flex justify-center gap-5">
            <button type="button" className={textButton} aria-expanded={showExample} onClick={() => setShowExample(!showExample)}>{showExample ? "Hide CSV example" : "CSV example"}</button>
            <button type="button" className={textButton} onClick={onLoadSample}>Try a sample</button>
          </div>
          {showExample ? <Example /> : null}
        </>
      )}
      {state.error ? <p role="alert" className="mt-3 text-sm leading-5 text-rose-700">{state.error}</p> : null}
      {state.enabled || state.error ? <button type="button" className={`${textButton} mt-4`} onClick={state.clear}>{state.enabled ? "Remove" : "Dismiss"}</button> : null}
    </>
  );
}
