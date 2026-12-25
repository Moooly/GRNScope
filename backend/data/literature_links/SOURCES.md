# Literature-reported regulatory links

`human.tsv.gz` is derived from **CollecTRI2 v2.0** (10 December 2026):

https://zenodo.org/records/25057309

Rebuild it with `scripts/build-literature-links.py`. The script checks the input
checksum, and `human.json` records the version, counts and output checksum.

## What was changed

- Only regulators in `../tf_gene_names/human.csv` are kept. Self-links are removed.
- **GEREDB evidence is excluded** because OmniPath lists it as academic-use only.
- `tier` is `stronger` when a curated source lists the link or at least two
  text-mined papers support it. A single text-mined paper is `limited`.
- `sign` needs 75% agreement among signed statements. Otherwise it is `mixed`,
  or `unknown` when no source states a sign.
- `family` is 1 when an NF-kB subunit carries exactly the same papers as the
  generic "NF-kB" entry, so the evidence does not identify the subunit.
- At most five PubMed IDs are stored per link. `paper_count` is the full count.

A listed link has been reported somewhere. It is not proof that the link is
direct or active in a particular cell type.

## Licence and credit

The Zenodo record is CC BY 4.0. CollecTRI2 combines ExTRI2, NTNU curation,
TRRUST v2, TFactS, DoRothEA A, SIGNOR, HTRIdb, GO annotations, CytReg,
Pavlidis 2021 and IntAct, which keep their own terms. TRRUST is CC BY-SA 4.0,
so its share-alike condition may apply to this derived table. This data is not
covered by the MIT licence of the GRNScope source code.
