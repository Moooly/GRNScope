"use client";

import styles from "./tutorial.module.css";
import { useEffect, useRef, useState } from "react";

function normalize(value: string) {
  return value.toLowerCase().replaceAll("β", " beta ").replaceAll("ρ", " rho ").replaceAll("α", " alpha ").replace(/[^a-z0-9]+/g, " ").trim();
}

// Read each text node once. Cloning the full tutorial on the first keystroke
// duplicates thousands of formula elements, most of which we never search.
function indexGuide() {
  return Array.from(document.querySelectorAll("#tutorial article > section[id], #analysis-overview")).flatMap(section => {
    const chapter = section.querySelector("h2, figcaption strong")?.textContent ?? "";
    const parts = new Map<Element, string[]>([[section, []]]);
    function collect(node: Node, text: string[]) {
      if (node.nodeType === 3) {
        text.push(node.nodeValue ?? "");
        return;
      }
      if (node instanceof Element) {
        if (node.classList.contains("katex-mathml")) return;
        if (node.hasAttribute("data-topic")) {
          if (!node.id) return;
          text = [];
          parts.set(node, text);
        }
      }
      for (let child = node.firstChild; child; child = child.nextSibling) collect(child, text);
    }
    collect(section, parts.get(section)!);
    return Array.from(parts, ([item, text]) => {
      const title = item === section ? chapter : item.querySelector("h3, h4")?.textContent.trim() ?? chapter;
      const keywords = normalize(item.getAttribute("data-keywords") ?? "");
      return {
        id: item.id, chapter, title, normalizedTitle: normalize(title), keywords,
        body: normalize(chapter + " " + text.join(" ") + " " + keywords),
      };
    });
  });
}

export function Contact() {
  return <button type="button" className="font-semibold text-brand hover:underline"
    onClick={() => window.dispatchEvent(new Event("grnscope:open-contact"))}>Contact us →</button>;
}

type Entry = { id: string; title: string };

const groups = [
  { start: "start", label: "Getting started", path: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM16 8l-2.5 5.5L8 16l2.5-5.5Z" },
  { start: "preprocessing", label: "Analysis setup", path: "M3 7h4m5 0h9M3 17h10m5 0h3M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Zm6 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z" },
  { start: "results", label: "Results & figures", path: "M3 3v17h18M8 15v-4m5 4V5m5 10V8" },
  { start: "downloads", label: "Reference", path: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1M12 6v14" },
];

function groupChapters(items: Entry[]) {
  return groups.map((group, i) => {
    const from = items.findIndex(item => item.id === group.start);
    const next = groups[i + 1];
    const to = next ? items.findIndex(item => item.id === next.start) : items.length;
    return { ...group, from, entries: items.slice(from, to) };
  });
}

function Contents({ sections, active, close, all, toggleAll }: {
  sections: ReturnType<typeof groupChapters>; active: string; close: () => void; all: boolean; toggleAll: () => void;
}) {
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  return <>
    <div className={styles.contents}>
      Contents
      <button type="button" onClick={() => { toggleAll(); setOverrides({}); }}>
        {all ? "Show current" : "Expand all"}
      </button>
    </div>
    {sections.map(({ start, label, path, entries }) => {
      const current = entries.some(item => item.id === active);
      const open = overrides[start] ?? (all || current);
      return <div key={start} className={styles.part}>
        <button className={styles.partTitle} type="button" aria-expanded={open}
          aria-controls={"contents-" + start} data-current={current}
          onClick={() => setOverrides({ ...overrides, [start]: !open })}>
          <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>
          {label}
          <svg className={styles.chevron} aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m6 4 4 4-4 4"/></svg>
        </button>
        <div id={"contents-" + start} hidden={!open} className={styles.entries}>
          {entries.map(({ id, title }) => <a key={id} className={styles.item} href={"#" + id}
            onClick={close} aria-current={id === active ? "location" : undefined}>{title}</a>)}
        </div>
      </div>;
    })}
  </>;
}

export default function GuideSearch({ items }: { items: Entry[] }) {
  const [active, setActive] = useState(items[0].id);
  const [all, setAll] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const index = useRef<ReturnType<typeof indexGuide>>([]);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<ReturnType<typeof indexGuide>>([]);
  function search(value: string) {
    setQuery(value);
    const words = normalize(value).split(" ").filter(word => word && !/^(i|my|do|how|can|the|a|to|is|why|does|what|are|in|s|where|when|an|for|with|it|of|on|t|you|me|find|and)$/.test(word));
    if (!words.length) { setMatches([]); return; }
    if (!index.current.length) index.current = indexGuide();
    const score = (title: string) => words.filter(word => title.includes(word)).length;
    setMatches(index.current.filter(item => words.every(word => item.body.includes(word)))
      .map(item => ({ item, rank: 2 * score(item.normalizedTitle) + score(item.keywords) }))
      .sort((a, b) => b.rank - a.rank).map(match => match.item));
  }

  const searching = Boolean(query.trim());
  function close() {
    setQuery("");
    setExpanded(false);
    input.current?.blur();
  }

  useEffect(() => {
    if (!expanded) return;
    function dismiss(event: Event) {
      if (event.target instanceof Node && !nav.current?.contains(event.target) && window.matchMedia("(max-width: 900px)").matches) close();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [expanded]);

  useEffect(() => {
    const chapters = items.map(item => document.getElementById(item.id)).filter(node => node !== null);
    let frame = 0;
    function update() {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = Math.min(1, Math.max(0, window.scrollY / Math.max(1, max)));
      if (progress.current) progress.current.style.transform = "scaleX(" + ratio + ")";
      let low = 0, high = chapters.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (chapters[mid].getBoundingClientRect().top <= 175) low = mid + 1;
        else high = mid;
      }
      const current = chapters[low - 1];
      setActive(ratio >= 0.9999 ? items[items.length - 1].id : current?.id ?? items[0].id);
    }
    function queueUpdate() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    function shortcut(event: KeyboardEvent) {
      if (event.key !== "/" || document.querySelector("dialog[open]") || event.ctrlKey || event.altKey || event.metaKey ||
        (event.target instanceof HTMLElement && (event.target.matches("input, textarea, select") || event.target.isContentEditable))) return;
      event.preventDefault();
      setExpanded(true);
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    }
    update();
    window.addEventListener("scroll", queueUpdate, { passive: true });
    window.addEventListener("resize", queueUpdate);
    window.addEventListener("keydown", shortcut);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queueUpdate);
      window.removeEventListener("resize", queueUpdate);
      window.removeEventListener("keydown", shortcut);
    };
  }, [items]);

  useEffect(() => {
    const menu = list.current;
    if (!menu) return;
    if (searching) {
      menu.scrollTop = 0;
      return;
    }
    const item = menu.querySelector('[aria-current="location"]');
    if (!item) return;
    const bounds = menu.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    const headingHeight = menu.querySelector("." + styles.contents)?.getBoundingClientRect().height ?? 0;
    if (rect.top < bounds.top + headingHeight) menu.scrollTop += rect.top - bounds.top - headingHeight - 28;
    if (rect.bottom > bounds.bottom) menu.scrollTop += rect.bottom - bounds.bottom + 28;
  }, [active, searching, query, all, expanded]);

  const sections = groupChapters(items);
  const position = items.findIndex(item => item.id === active);
  return <nav ref={nav} aria-label="Tutorial chapters" className={styles.nav} data-open={expanded || searching}
    onKeyDown={event => { if (event.key === "Escape") close(); }}>
    <div className={styles.progress} ref={progress} aria-hidden="true"/>
    <div className={styles.toolbar}>
      <select aria-label="Jump to chapter" value={active} onChange={event => { location.hash = event.target.value; }}>
        {sections.map(({ start, label, entries, from }) => <optgroup key={start} label={label}>
          {entries.map(({ id, title }, i) => <option value={id} key={id}>{from + i + 1}. {title}</option>)}
        </optgroup>)}
      </select>
      <div className={styles.find} role="search">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="8" cy="8" r="6"/><path d="m13 13 5 5"/></svg>
        <input ref={input} type="search" aria-label="Search the tutorial" placeholder="Search" value={query}
          onFocus={() => setExpanded(true)} onChange={event => search(event.target.value)}
          onKeyDown={event => {
            const first = list.current?.querySelector<HTMLElement>(searching ? "a" : "button[aria-expanded]");
            if (event.key === "Enter" && matches.length && searching) first?.click();
            if (event.key === "ArrowDown") {event.preventDefault(); first?.focus();}
          }}/>
        {!query && <kbd>/</kbd>}
      </div>
      <button className={styles.cancel} type="button" onClick={close}>Cancel</button>
    </div>
    <div ref={list} className={styles.chapters}>
      {searching ? <>
        <div className={styles.group} role="status">{matches.length ? matches.length + (matches.length === 1 ? " match" : " matches") : "No matches"}</div>
        {matches.map(item => <a className={styles.match} key={item.id} href={"#" + item.id} onClick={close}>
          {item.chapter !== item.title && <small>{item.chapter}</small>}{item.title}
        </a>)}
        {!matches.length && <div className="px-2 text-sm text-slate-600">
          Try a shorter term such as “CSV” or “rank”.
          <button className="my-3 block font-semibold text-brand" type="button" onClick={close}>Clear search</button>
          <a href="#faq" onClick={close} className="text-brand underline">Troubleshooting</a>
        </div>}
      </> : <Contents key={active} sections={sections} active={active} close={close} all={all} toggleAll={() => setAll(!all)}/>}
    </div>
    <div className={styles.pager}>
      <span>Chapter <b>{position + 1}</b> of {items.length}</span>
      {[-1, 1].map(delta => {
        const target = items[position + delta];
        const label = delta < 0 ? "Previous chapter" : "Next chapter";
        const arrow = <svg width="18" height="18" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d={delta < 0 ? "M17 10H3m6-6-6 6 6 6" : "M3 10h14m-6-6 6 6-6 6"}/>
        </svg>;
        return target ? <a key={delta} href={"#" + target.id} onClick={close} aria-label={label + ", " + target.title} title={target.title}>{arrow}</a>
          : <button key={delta} type="button" disabled aria-label={label}>{arrow}</button>;
      })}
    </div>
  </nav>;
}
