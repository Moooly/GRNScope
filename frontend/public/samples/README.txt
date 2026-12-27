GRNScope sample dataset
=======================

BEELINE sample for gonadal sex determination (GSD)
https://murali-group.github.io/Beeline/running-beeline.html#input-datasets

BoolODE simulated 2,000 cells from the human model by Ríos et al. (2015).
The full example matrix contains 19 model variables including the urogenital
ridge input (UGR). The demo used Human and Log-normalized as analysis settings.
All 19 rows passed the 10% detection filter.

Model       https://doi.org/10.1186/s12976-015-0023-0
BEELINE     https://doi.org/10.1038/s41592-019-0690-6

The reference network has 79 distinct directed pairs. Excluding three
self-loops leaves 76 benchmark edges.

ExpressionData.csv contains the original expression matrix with cells in columns.
GroundTruthNetwork.csv gives the reference regulator, target and sign in
Gene1, Gene2 and Type (+/-).
PseudoTime.csv contains the Slingshot estimates from GRNScope, with a column
for each lineage. NA indicates cells outside that lineage.
Slingshot   https://doi.org/10.1186/s12864-018-4772-0

The sample loader reuses these estimates. Repeated runs may produce different
results. Open the completed demo to explore the archived outputs.
