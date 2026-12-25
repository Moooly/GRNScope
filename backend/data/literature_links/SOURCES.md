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

## Mouse projects

The evidence is indexed by human gene, and CollecTRI2 does not say which species
each paper studied. Mouse genes are therefore matched to human genes first, with
`mouse_orthologs.tsv.gz`, derived from the **Mouse Genome Informatics (MGI)**
mouse-human homology report of 21 December 2026:

https://www.informatics.jax.org/downloads/reports/HOM_MouseHumanSequence.rpt

Rebuild it with `scripts/build-mouse-orthologs.py`. MGI replaces the report weekly,
so `mouse_orthologs.json` records the checksum of the one used.

- `one_to_one`: neither gene has another homolog in the other species.
- `same_symbol`: one of the two genes has extra homologs, and this pair shares
  the official symbol (for example Pou5f1 and POU5F1, which has the copy POU5F1B).
- `none`: no clear match, so the human column is empty. Families with extra genes on both sides, such as Cxcl1/2/3, and genes without a
  same-named partner, such as Ins1 and Ins2, are in this group. Edges with these
  genes are shown as "can't check".

A match says that the genes correspond. It does not say the link was seen in mouse.

## Licence and credit

`mouse_orthologs.tsv.gz` is a filtered subset of the MGI report. MGI data are
CC BY 4.0, copyright The Jackson Laboratory.

For `human.tsv.gz`, the Zenodo record is CC BY 4.0. CollecTRI2 combines
ExTRI2, NTNU curation, TRRUST v2, TFactS, DoRothEA A, SIGNOR, HTRIdb, GO
annotations, CytReg, Pavlidis 2021 and IntAct, which keep their own terms. TRRUST is CC BY-SA 4.0,
so its share-alike condition may apply to this derived table. This data is not
covered by the MIT licence of the GRNScope source code.
