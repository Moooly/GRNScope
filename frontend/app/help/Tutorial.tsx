import Link from "next/link";
import type { ReactNode } from "react";
import GuideSearch from "./GuideSearch";
import AnalysisOverview from "./AnalysisOverview";
import styles from "./tutorial.module.css";

type Chapter = { id: string; title: string; content: ReactNode };

export default function Tutorial({ chapters }: { chapters: Chapter[] }) {
  return <main className={styles.page} id="tutorial">
    <div className={`site-width ${styles.layout}`}>
      <GuideSearch items={chapters.map(({ id, title }) => ({ id, title }))}/>
      <article className={styles.reader}>
        <header className={styles.cover}>
          <div className={styles.intro}>
            <h1>GRNScope tutorial</h1>
            <div className={styles.actions}>
              <Link href="/projects/demo" target="_blank" rel="noopener" className="grn-action grn-action-primary">
                Open demo <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3 13 13 3M4 3h9v9"/></svg>
              </Link>
              <Link href="/projects?create=1" prefetch={false} className="grn-action grn-action-secondary">New project</Link>
            </div>
          </div>
          <p>Learn how to infer a gene regulatory network from single-cell expression data, compare methods, and interpret predicted links. Follow the demo or use your own data.</p>
          <AnalysisOverview/>
        </header>
        {chapters.map(({ id, title, content }, index) => <section id={id} key={id} aria-labelledby={id + "-title"} className={styles.chapter}>
          <header className={styles.chapterHeading}>
            <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <h2 id={id + "-title"}><a href={"#" + id}>{index === 0 ? "Follow SOX9 in the demo" : title}</a></h2>
            <a href="#tutorial" title="Back to top" aria-label="Back to top">
              <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6"><path d="M10 17V5M4 11l6-6 6 6M4 2h12"/></svg>
            </a>
          </header>
          <div className={styles.body}>{content}</div>
        </section>)}
      </article>
    </div>
  </main>;
}
