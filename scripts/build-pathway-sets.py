"""Build the human and mouse pathway tables from Reactome and the Gene Ontology.

    python scripts/build-pathway-sets.py INPUT_DIR backend/data/pathways

INPUT_DIR holds these files, with their original names:
    https://reactome.org/download/current/Ensembl2Reactome_All_Levels.txt
    https://reactome.org/download/current/ReactomePathwaysRelation.txt
    https://current.geneontology.org/ontology/go-basic.obo
    https://current.geneontology.org/annotations/goa_human.gaf.gz
    https://current.geneontology.org/annotations/mgi.gaf.gz
Regeneration from the same inputs gives identical bytes.
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GENCODE = ROOT / 'backend/data/gencode_reference'
SPECIES = {
    'human': ('Homo sapiens', 'goa_human.gaf.gz', GENCODE / 'gencode_v50_gene_coordinates.tsv'),
    'mouse': ('Mus musculus', 'mgi.gaf.gz', GENCODE / 'gencode_vM39_gene_coordinates.tsv.gz'),
}
# Larger sets ("metabolism", "signal transduction") say too little about a gene list.
MIN_GENES, MAX_GENES = 5, 500
INPUTS = ('Ensembl2Reactome_All_Levels.txt', 'ReactomePathwaysRelation.txt', 'go-basic.obo', 'goa_human.gaf.gz', 'mgi.gaf.gz')
# Reactome's "Disease" branch mostly renames ordinary pathways (ribosomal genes
# become "Influenza Viral RNA Transcription"), so what sits only there is left out.
DISEASE = ('R-HSA-1643685', 'R-MMU-1643685')
BIOLOGICAL_PROCESS = 'biological_process'
PARENT_RELATIONS = ('is_a', 'part_of')


def open_text(path):
    return gzip.open(path, 'rt', encoding='utf-8', newline='') if str(path).endswith('.gz') \
        else open(path, encoding='utf-8', newline='')


def read_ontology(path):
    """Release, and {term: (name, parents)} for current biological processes."""
    release, terms, block = '', {}, None

    def keep(block):
        if block and block['namespace'] == BIOLOGICAL_PROCESS and not block['obsolete']:
            terms[block['id']] = (block['name'], block['parents'])

    with open(path, encoding='utf-8') as stream:
        for line in stream:
            line = line.rstrip('\n')
            if line.startswith('data-version:'):
                release = line.split('releases/')[-1].strip()
            elif line.startswith('['):
                keep(block)
                block = {'id': '', 'name': '', 'namespace': '', 'obsolete': False, 'parents': []} if line == '[Term]' else None
            elif block is not None and ': ' in line:
                key, value = line.split(': ', 1)
                if key in ('id', 'name', 'namespace'):
                    block[key] = value
                elif key == 'is_obsolete':
                    block['obsolete'] = value == 'true'
                elif key == 'is_a':
                    block['parents'].append(value.split(' ')[0])
                elif key == 'relationship' and value.split(' ')[0] in PARENT_RELATIONS:
                    block['parents'].append(value.split(' ')[1])
        keep(block)
    return release, terms


def ancestors(term, terms, found):
    if term not in found:
        found[term] = {term}.union(*(ancestors(parent, terms, found) for parent in terms[term][1] if parent in terms))
    return found[term]


def disease_only(path):
    """Pathways that can be reached from the Disease branch and from no other."""
    children, below = {}, set()
    with open(path, encoding='utf-8') as stream:
        for line in stream:
            parent, child = line.split()
            children.setdefault(parent, []).append(child)
            below.add(child)

    def reach(starts):
        found, waiting = set(), list(starts)
        while waiting:
            pathway = waiting.pop()
            if pathway not in found:
                found.add(pathway)
                waiting += children.get(pathway, [])
        return found

    return reach(DISEASE) - reach(set(children) - below - set(DISEASE))


def ontology_sets(path, terms):
    """Genes of each process, counting a gene for every broader process as well."""
    sets, closure, generated = {}, {}, ''
    with open_text(path) as stream:
        for line in stream:
            if line.startswith('!'):
                if not generated and line.startswith('!date-generated:'):
                    generated = line.split(':', 1)[1].strip()[:10]
                continue
            row = line.rstrip('\n').split('\t')
            symbol, relation, term = row[2], row[3], row[4]
            if row[8] != 'P' or 'NOT' in relation.split('|') or term not in terms:
                continue
            for broader in ancestors(term, terms, closure):
                sets.setdefault(broader, set()).add(symbol)
    return generated, sets


def build(inputs, output):
    inputs, output = Path(inputs), Path(output)
    output.mkdir(parents=True, exist_ok=True)
    go_release, terms = read_ontology(inputs / 'go-basic.obo')
    reactome = {name: {} for name, *_ in SPECIES.values()}
    skipped = disease_only(inputs / 'ReactomePathwaysRelation.txt')
    with open(inputs / 'Ensembl2Reactome_All_Levels.txt', encoding='utf-8') as stream:
        for line in stream:
            gene, pathway, _, title, _, organism = line.rstrip('\n').split('\t')
            if organism in reactome and pathway not in skipped and gene.startswith(('ENSG', 'ENSMUSG')):
                reactome[organism].setdefault((pathway, title.strip()), set()).add(gene.split('.')[0])

    summary = {'sources': {
        'reactome': {'name': 'Reactome', 'version': '99', 'license': 'CC0 1.0', 'url': 'https://reactome.org'},
        'go': {'name': 'Gene Ontology', 'version': go_release, 'license': 'CC BY 4.0', 'url': 'https://geneontology.org'},
    }, 'min_genes': MIN_GENES, 'max_genes': MAX_GENES, 'species': {}, 'inputs': {}}
    for species, (organism, annotations, coordinates) in SPECIES.items():
        with open_text(coordinates) as stream:
            symbols = {row['gene_id_base']: row['gene_name'] for row in csv.DictReader(stream, delimiter='\t')}
        generated, processes = ontology_sets(inputs / annotations, terms)
        rows = [('reactome', pathway, title, {symbols[gene] for gene in genes if gene in symbols})
                for (pathway, title), genes in reactome[organism].items()]
        rows += [('go', term, terms[term][0], genes) for term, genes in processes.items()]
        rows = sorted((source, key, name, sorted(genes)) for source, key, name, genes in rows
                      if MIN_GENES <= len(genes) <= MAX_GENES)
        table = output / f'{species}.tsv.gz'
        with table.open('wb') as target, gzip.GzipFile(filename='', mode='wb', fileobj=target, mtime=0) as packed, \
                io.TextIOWrapper(packed, encoding='utf-8', newline='') as stream:
            writer = csv.writer(stream, delimiter='\t', lineterminator='\n')
            writer.writerow(['source', 'id', 'name', 'genes'])
            writer.writerows([source, key, name, '|'.join(genes)] for source, key, name, genes in rows)
        summary['species'][species] = {
            'annotations_generated': generated, 'sha256': hashlib.sha256(table.read_bytes()).hexdigest(),
            'reactome_count': sum(row[0] == 'reactome' for row in rows), 'go_count': sum(row[0] == 'go' for row in rows),
            'gene_count': len({gene for row in rows for gene in row[3]}),
        }
    for name in INPUTS:
        with (inputs / name).open('rb') as stream:
            summary['inputs'][name] = hashlib.file_digest(stream, 'sha256').hexdigest()
    (output / 'pathways.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('input_dir')
    parser.add_argument('output_dir')
    args = parser.parse_args()
    build(args.input_dir, args.output_dir)
