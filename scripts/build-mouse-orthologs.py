"""Build the mouse-to-human gene table used to check mouse projects.

    python scripts/build-mouse-orthologs.py HOM_MouseHumanSequence.rpt backend/data/literature_links --released 2026-12-21

The input is https://www.informatics.jax.org/downloads/reports/HOM_MouseHumanSequence.rpt.
MGI replaces it weekly, so give the file's own date (its Last-Modified header).
Regeneration from the same input gives identical bytes.
"""
import argparse
from collections import defaultdict
import csv
import gzip
import hashlib
import io
import json
from pathlib import Path

MOUSE, HUMAN = '10090', '9606'


def read_pairs(text):
    """All mouse-human homologs, as mouse -> humans and human -> mice."""
    groups = defaultdict(lambda: (set(), set()))
    for row in csv.DictReader(io.StringIO(text), delimiter='\t'):
        if row['NCBI Taxon ID'] in (MOUSE, HUMAN):
            groups[row['DB Class Key']][row['NCBI Taxon ID'] == HUMAN].add(row['Symbol'])
    humans, mice = defaultdict(set), defaultdict(set)
    for mouse_symbols, human_symbols in groups.values():
        for mouse in mouse_symbols:
            humans[mouse]  # Listed even without a human homolog.
            for human in human_symbols:
                humans[mouse].add(human)
                mice[human].add(mouse)
    return humans, mice


def clear_matches(humans, mice):
    """Keep a pair when neither gene has a real alternative.

    One-to-one pairs always count. If only one side has extra homologs (often a
    recent copy, such as POU5F1B beside POU5F1), the pair with the same official
    symbol counts. Families with extra genes on both sides are left out.
    """
    matches = {}
    for mouse, candidates in humans.items():
        for human in candidates:
            if len(candidates) == 1 and len(mice[human]) == 1:
                matches[mouse] = (human, 'one_to_one')
            elif human == mouse.upper() and 1 in (len(candidates), len(mice[human])):
                matches[mouse] = (human, 'same_symbol')
    return matches


def build(source, output, released):
    raw = Path(source).read_bytes()
    humans, mice = read_pairs(raw.decode('utf-8'))
    matches = clear_matches(humans, mice)
    if len(matches) < 15000 or len({human for human, _ in matches.values()}) != len(matches):
        raise SystemExit('Unexpected matches. Check that the input is the MGI mouse-human homology report.')

    output = Path(output)
    table = output / 'mouse_orthologs.tsv.gz'
    with table.open('wb') as target_file, \
            gzip.GzipFile(filename='', mode='wb', fileobj=target_file, mtime=0) as compressed, \
            io.TextIOWrapper(compressed, encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream, delimiter='\t', lineterminator='\n')
        writer.writerow(['mouse', 'human', 'match'])
        # Genes without a clear match keep an empty human column, so they are still
        # known to be real genes.
        writer.writerows([mouse, *matches.get(mouse, ('', 'none'))] for mouse in sorted(humans))
    provenance = {
        'name': 'MGI', 'released': released, 'species': 'mouse',
        'url': 'https://www.informatics.jax.org/homology.shtml', 'license': 'CC BY 4.0',
        'input_md5': hashlib.md5(raw).hexdigest(), 'sha256': hashlib.sha256(table.read_bytes()).hexdigest(),
        'gene_count': len(humans), 'matched_count': len(matches),
        'same_symbol_count': sum(kind == 'same_symbol' for _, kind in matches.values()),
    }
    (output / 'mouse_orthologs.json').write_text(json.dumps(provenance, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(provenance, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('input')
    parser.add_argument('output_dir')
    parser.add_argument('--released', required=True)
    args = parser.parse_args()
    build(args.input, args.output_dir, args.released)
