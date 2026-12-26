import { useState } from "react";
import { communityColor } from "./communities";

export type Community = { group: number; genes: string[] };
const FIRST = 6;

/** The communities of the network, largest first. A row opens its community. */
export default function CommunityList({ communities, onOpen, onHover }: {
  communities: Community[];
  onOpen: (group: number) => void;
  onHover: (group: number | null) => void;
}) {
  const [all, setAll] = useState(false);
  return <section className="tp-section">
    <div className="tp-section-head"><h4>Communities · {communities.length}</h4>
      {communities.length > FIRST && <button type="button" className="tp-more-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : "Show all"}</button>}
    </div>
    <div className="tp-communities" onMouseLeave={() => onHover(null)}>
      {(all ? communities : communities.slice(0, FIRST)).map(({ group, genes }) => (
        <button key={group} type="button" title={genes.join(", ")} aria-label={`Open community C${group}, ${genes.length} genes`}
          onMouseEnter={() => onHover(group)} onClick={() => { onHover(null); onOpen(group); }}>
          <i style={{ background: communityColor(group) }} />
          <b>C{group}</b>
          <em>{genes.slice(0, 6).join(", ")}</em>
          <span>{genes.length} genes</span>
        </button>
      ))}
    </div>
  </section>;
}

/** Heads the panel while one community is open, with steps to its neighbours. */
export function CommunityHeader({ communities, group, onOpen }: {
  communities: Community[];
  group: number;
  onOpen: (group: number | null) => void;
}) {
  const at = communities.findIndex(c => c.group === group);
  const step = (by: number) => onOpen(communities[(at + by + communities.length) % communities.length].group);
  return <div className="circos-panel-context tp-community-head">
    <i style={{ background: communityColor(group) }} />
    <span>Community C{group} · {communities[at]?.genes.length ?? 0} genes</span>
    <button type="button" className="tp-x" aria-label="Previous community" title="Previous community" onClick={() => step(-1)}>‹</button>
    <button type="button" className="tp-x" aria-label="Next community" title="Next community" onClick={() => step(1)}>›</button>
    <button type="button" className="tp-x" aria-label="Show all communities" title="Show all communities" onClick={() => onOpen(null)}>✕</button>
  </div>;
}
