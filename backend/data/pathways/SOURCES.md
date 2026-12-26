# Pathway gene sets

`human.tsv.gz` and `mouse.tsv.gz` list the genes of each pathway or process.
`pathways.json` records the versions, counts and checksums.

- **Reactome**, release 99. Data are CC0 1.0. https://reactome.org
- **Gene Ontology**, biological process. CC BY 4.0. https://geneontology.org

Rebuild both with `scripts/build-pathway-sets.py`, which lists the input files.

## What was changed

- Sets with fewer than 5 or more than 500 genes are left out.
- Reactome pathways found only under its "Disease" branch are left out. They
  mostly repeat ordinary pathways under misleading names.
- A gene of a Gene Ontology process also counts for the broader processes above
  it (`is_a` and `part_of`). `NOT` annotations are removed. Annotations inferred
  by computer are kept.
- Reactome genes are matched through Ensembl IDs to the GENCODE names in
  `../gencode_reference`. Mouse pathways in Reactome are projected from human.
