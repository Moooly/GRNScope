"""Build the compact human literature-link table from the CollecTRI2 release.

    python scripts/build-literature-links.py CollecTRI2.tsv.gz backend/data/literature_links

The input is the aggregated table at https://zenodo.org/records/25057309 (v2.0).
Regeneration from the same input gives identical bytes.
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
from pathlib import Path
import re

INPUT_MD5 = '958f56c710a2f995827c9d89a5d353bd'
TEXT_MINED = 'ExTRI2'
# GEREDB is listed as academic-use only, so none of its evidence is imported.
EXCLUDED = ('GEREDB',)
# Source -> column holding its sign statements (None: the source gives no sign).
SOURCES = {
    'ExTRI2': 'Sign', 'NTNU Curated': 'Sign', 'TRRUST': 'Regulation', 'TFactS': 'Sign',
    'DoRothEA_A': 'Effect', 'SIGNOR': 'Sign', 'HTRI': None, 'GOA': 'Sign',
    'CytReg': 'Activation/Repression', 'Pavlidis2021': 'MoR', 'IntAct': None,
}
POSITIVE = {'up', 'activation', '+', 'stimulate'}
NEGATIVE = {'down', 'repression', '-', 'inhibit'}
SIGN_AGREEMENT = 0.75
MAX_PMIDS = 5
# CollecTRI2 copies evidence for the generic name "NF-kB" onto each member.
FAMILY_NAME = 'NFKB'
FAMILY_MEMBERS = {'NFKB1', 'NFKB2', 'RELA', 'RELB', 'REL'}


def tokens(value):
    return [part.strip() for part in re.split(r'[|;,]', value) if part.strip()]


def summarize(row):
    """Evidence for one regulator-target pair, or None if no usable source."""
    present = [name for name in SOURCES if row[f'[{name}] present']]
    if not present:
        return None
    curated, mined = set(), set()
    positive = negative = 0
    for name in present:
        papers = {value for value in tokens(row[f'[{name}] PMID']) if value.isdigit()}
        (mined if name == TEXT_MINED else curated).update(papers)
        if SOURCES[name]:
            for value in tokens(row[f'[{name}] {SOURCES[name]}']):
                positive += value.lower() in POSITIVE
                negative += value.lower() in NEGATIVE
    signed = positive + negative
    share = positive / signed if signed else None
    sign = ('unknown' if share is None else 'activation' if share >= SIGN_AGREEMENT
            else 'repression' if share <= 1 - SIGN_AGREEMENT else 'mixed')
    papers = curated | mined
    has_curated = any(name != TEXT_MINED for name in present)
    # Curated papers first, then the most recent.
    ordered = sorted(curated, key=int, reverse=True) + sorted(mined - curated, key=int, reverse=True)
    return {
        'tier': 'stronger' if has_curated or len(mined) >= 2 else 'limited',
        'sign': sign, 'papers': papers, 'pmids': ordered[:MAX_PMIDS], 'sources': present,
    }


def build(source, output, tf_reference):
    raw = Path(source).read_bytes()
    if hashlib.md5(raw).hexdigest() != INPUT_MD5:
        raise SystemExit('The input is not CollecTRI2 v2.0. Review the new release before updating INPUT_MD5.')
    with open(tf_reference, encoding='utf-8-sig', newline='') as stream:
        factors = {row['gene_symbol'] for row in csv.DictReader(stream)}

    with io.TextIOWrapper(gzip.GzipFile(fileobj=io.BytesIO(raw)), encoding='utf-8', newline='') as stream:
        next(stream)  # Workflow metadata line.
        header = next(stream).rstrip('\n').split('\t')
        header[1:3] = ['regulator', 'target']
        missing = [f'[{name}] {suffix}' for name, sign in SOURCES.items()
                   for suffix in ('present', 'PMID', sign) if suffix and f'[{name}] {suffix}' not in header]
        if missing:
            raise SystemExit(f'Missing input columns: {missing}')
        pairs = {}
        for line in stream:
            cells = line.rstrip('\n').split('\t')
            row = dict(zip(header, cells + [''] * (len(header) - len(cells))))
            regulator, target = row['regulator'], row['target']
            if regulator == target or (regulator not in factors and regulator != FAMILY_NAME):
                continue
            evidence = summarize(row)
            if evidence:
                pairs[regulator, target] = evidence

    generic = {target: value['papers'] for (regulator, target), value in pairs.items() if regulator == FAMILY_NAME}
    rows = []
    for (regulator, target), value in sorted(pairs.items()):
        if regulator == FAMILY_NAME:
            continue
        family = regulator in FAMILY_MEMBERS and bool(value['papers']) and generic.get(target) == value['papers']
        rows.append([regulator, target, value['tier'], value['sign'], int(family),
                     len(value['papers']), '|'.join(value['pmids']), '|'.join(value['sources'])])

    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    table = output / 'human.tsv.gz'
    with table.open('wb') as target_file, \
            gzip.GzipFile(filename='', mode='wb', fileobj=target_file, mtime=0) as compressed, \
            io.TextIOWrapper(compressed, encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream, delimiter='\t', lineterminator='\n')
        writer.writerow(['regulator', 'target', 'tier', 'sign', 'family', 'paper_count', 'pmids', 'sources'])
        writer.writerows(rows)
    provenance = {
        'name': 'CollecTRI2', 'version': '2.0', 'released': '2026-12-10', 'species': 'human',
        'url': 'https://zenodo.org/records/25057309', 'license': 'CC BY 4.0',
        'input_md5': INPUT_MD5, 'sha256': hashlib.sha256(table.read_bytes()).hexdigest(),
        'excluded_sources': list(EXCLUDED), 'sign_agreement': SIGN_AGREEMENT,
        'link_count': len(rows), 'regulator_count': len({row[0] for row in rows}),
        'stronger_count': sum(row[2] == 'stronger' for row in rows),
        'family_count': sum(row[4] for row in rows),
    }
    (output / 'human.json').write_text(json.dumps(provenance, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(provenance, indent=2))


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('input')
    parser.add_argument('output_dir')
    parser.add_argument('--tf-reference', default=root / 'backend/data/tf_gene_names/human.csv')
    args = parser.parse_args()
    build(args.input, args.output_dir, args.tf_reference)
