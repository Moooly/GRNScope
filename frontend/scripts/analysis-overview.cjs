/* eslint-disable @typescript-eslint/no-require-imports -- Standalone Node generator. */
// Regenerate with node scripts/analysis-overview.cjs after refreshing the archived demo.
// The website serves only the resulting SVG. No project files are read at request time.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);
const { benchmarkEdgeKey, computeBeelineBenchmarkMetrics } = require("../app/projects/[projectId]/_lib/benchmark.ts");

const read = file => fs.readFileSync(path.join(__dirname, "../../backend/data/demo_project", file), "utf8");
const json = file => JSON.parse(read(file));
// These fixed demo tables contain only plain identifiers and numeric fields.
function csv(file) {
  const rows = read(file).trim().split(/\r?\n/).map(line => line.split(","));
  assert(rows.every(row => row.length === rows[0].length && !row.some(field => field.includes('"'))));
  return rows.slice(1);
}
const expression = Object.fromEntries(csv("inputs/ExpressionData.csv").map(([g,...x]) => [g, x.map(Number)]));
const cellIds = read("inputs/ExpressionData.csv").split(/\r?\n/)[0].split(",").slice(1);
const times = new Map(csv("inputs/PseudoTime.csv").map(([cell,a,b]) => [cell,[+a,+b]]));
const embedding = csv("inputs/SlingshotEmbedding.csv");
const curves = csv("inputs/SlingshotCurves.csv");
const genes = ["SRY","SOX9","FGF9","PGD2","DMRT1","DHH","AMH","DKK1","NR5A1","GATA4","WT1mKTS","WT1pKTS","UGR","CBX2","NR0B1","FOXL2","WNT4","RSPO1","CTNNB1"];
const candidateGenes = new Set(genes);
assert.deepEqual(candidateGenes, new Set(Object.keys(expression)));
const reference = csv("inputs/GroundTruthNetwork.csv").filter(([a,b]) => a!==b);
assert.deepEqual(candidateGenes, new Set(reference.flatMap(([a,b]) => [a,b])));
const truth = new Set(reference.map(([a,b]) => benchmarkEdgeKey(a,b)));
const possibleEdges = genes.length * (genes.length-1);
const methods = ["Pearson","PPCOR","PIDC","GENIE3","GRNBoost2","CellOracle","LEAP","SCODE","SINCERITIES","GRISLI","GRNVBEM","SCRIBE","SINGE"].map(name => {
  const algorithmId = name.toUpperCase();
  const runs = json("results/"+algorithmId+".json").network_summary.processed_runs;
  const edges = csv("results/"+algorithmId+"/rankedEdges.csv").map(([source,target,score]) => ({source,target,score:+score}));
  const metrics = computeBeelineBenchmarkMetrics({algorithmId, edges, candidateGenes, truth, truthSigns:new Map(), possibleEdges});
  const top = metrics.rankedEdges.filter(e => e.score>0).slice(0,50);
  return {name,runs,metrics,top,keys:new Set(top.map(e=>benchmarkEdgeKey(e.source,e.target)))};
});
const run = json("perturbations/manifest.json").runs.find(r => r.gene==="FOXL2" && r.perturbation_value===0);
const shift = json("perturbations/runs/"+run.run_id+"/result.json");
assert.equal(embedding.length,cellIds.length);
assert.equal(truth.size,76);
assert.equal(cellIds.length,2000);
assert.equal(methods.length,13);
assert.equal(shift.cells_analyzed,cellIds.length);

const navy="#183952", blue="#2166a2", teal="#007e7d", plum="#714f99", rust="#b45828", grey="#49657b", grid="#d5e1e9", rose="#c44965";
const round = n => Math.round(n*10)/10;
const mean = a => a.reduce((s,v)=>s+v,0)/a.length;
const escape = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const markup = [];
const add = s => markup.push(s);
function text(x,y,label,size=16,color=navy,weight=400,anchor="start") {
  add('<text x="'+round(x)+'" y="'+round(y)+'" fill="'+color+'" font-size="'+size+'" font-weight="'+weight+'" text-anchor="'+anchor+'">'+escape(label)+'</text>');
}
const center = (x,y,label,size,color,weight) => text(x,y,label,size,color,weight,"middle");
function box(x,y,w,h,fill,r=0,stroke="none") {
  add('<rect x="'+round(x)+'" y="'+round(y)+'" width="'+round(w)+'" height="'+round(h)+'" rx="'+r+'" fill="'+fill+'" stroke="'+stroke+'"/>');
}
function line(d,color=grid,width=1,extra="") {
  add('<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="'+width+'" '+extra+'/>');
}
function point(x,y,r,color) {
  add('<circle cx="'+round(x)+'" cy="'+round(y)+'" r="'+r+'" fill="'+color+'"/>');
}
const xy = (x,y) => round(x)+","+round(y);
const poly = points => "M"+points.map(([x,y])=>xy(x,y)).join("L");
function panel(x,y,w,h,letter,title,color,tint,draw) {
  add('<g transform="translate('+x+' '+y+')"><title>'+escape(title)+'</title>');
  box(0,0,w,h,"#fff",10,grid);
  box(1,1,w-2,47,tint,9);
  box(1,38,w-2,10,tint);
  box(12,10,28,28,color,6);
  center(26,31,letter,20,"white",700);
  text(53,32,title,23,color,700);
  draw();
  add("</g>");
}
// Batch marks of one color into paths to keep the vector asset small.
function scatter(points,color,r=3,opacity=.48) {
  if (points.length) line(points.map(([x,y])=>"M"+xy(x,y)+"h.01").join(""),color,r,'stroke-linecap="round" opacity="'+opacity+'"');
}
function tiles(rows,x,y,w,h,palette) {
  const paths=palette.map(()=>"");
  rows.forEach((row,i)=>row.forEach((v,j)=>{
    const k=Math.round(Math.min(1,Math.max(0,v))*(palette.length-1));
    paths[k]+="M"+xy(x+w*j,y+h*i)+"h"+round(w-.5)+"v"+round(h-.5)+"h-"+round(w-.5)+"Z";
  }));
  paths.forEach((p,i)=>{ if(p) add('<path fill="'+palette[i]+'" d="'+p+'"/>'); });
}
add('<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="1060" viewBox="0 0 1500 1060" font-family="Arial, Helvetica, sans-serif" role="img" aria-labelledby="title desc">');
add('<title id="title">GRNScope — single-cell gene regulatory networks</title><desc id="desc">Archived BEELINE simulation. Expression by lineage, GENIE3 predictions, Slingshot trajectories, method agreement, directed reference benchmarks and a CellOracle simulation. All examples describe this demo only.</desc>');
box(0,0,1500,1060,"#fff");
text(16,49,"GRNScope",46,navy,700);
line("M284 15V54","#92b3c5",2);
text(306,43,"Single-cell gene regulatory network inference and analysis",29,navy,600);
line("M15 66H1485",grid,1.5);
const workflow=[
  ["Expression","CSV or AnnData",blue],
  ["Gene selection","Detection and variance",teal],
  ["Inference",methods.length+" methods",plum],
  ["Resampling","Bootstrap confidence",rust],
  ["Networks","Compare and evaluate",blue],
];
workflow.forEach(([stage,label,c],i)=>{
  const x=18+i*296;
  if(i) line("M"+(x-20)+" 96l10 12-10 12","#a0b7c6",2.5);
  add('<g transform="translate('+x+' 80)">');
  if(i===0) for(const [x,y,r] of [[20,16,12],[45,18,9],[37,42,13],[12,41,8]]){
    point(x,y,r,"#cce3f6"); point(x+1,y-1,r*.48,c);
    add('<circle cx="'+x+'" cy="'+y+'" r="'+r+'" stroke="'+c+'" stroke-width="1.6" fill="none"/>');
  }
  if(i===1) for(let j=0;j<6;j++) {
    const d=Math.sin(j*.96)*17;
    line("M"+xy(30-d,5+j*9)+"h"+round(2*d),c,2);
    point(30-d,5+j*9,3.5,c); point(30+d,5+j*9,3.5,"#4fb6a8");
  }
  if(i===2) for(let j=0;j<3;j++){
    const y=10+j*17;
    line("M6 "+y+"H54",c,2);
    point([18,42,26][j],y,6,c);point([18,42,26][j],y,2.6,"white");
  }
  if(i===3) {
    line("M10 27A21 21 0 0 1 49 17l-1-10M49 17l-10-1M51 31A21 21 0 0 1 12 41l1 10M12 41l10 1",c,3);
    for(let k=0;k<9;k++) point(23+k%3*7,22+Math.floor(k/3)*7,2.5,c);
  }
  if(i===4) {
    line("M10 12L30 30L50 7M30 30L50 48M30 30L9 45",c,2.5);
    for(const [x,y] of [[10,12],[30,30],[50,7],[50,48],[9,45]]) point(x,y,6.5,x===30?teal:c);
  }
  text(70,24,stage,24,c,700);text(70,49,label,17.5,grey,500);
  add("</g>");
});

const lineages=[0,1].map(k=>cellIds.map((id,i)=>({i,t:times.get(id)[k]})).filter(d=>Number.isFinite(d.t)).sort((a,b)=>a.t-b.t));
const bins=(list,n)=>Array.from({length:n},(_,i)=>list.slice(Math.floor(i*list.length/n),Math.floor((i+1)*list.length/n)));
const average=(g,bin)=>mean(bin.map(({i})=>expression[g][i]));
const heat=["#254c88","#3977ad","#6aa4c9","#a7cde0","#d9e8ee","#f9f6e9","#f8dfab","#f4b777","#e98653","#cd4e39","#972f40"];
panel(14,155,450,418,"A","Single-cell expression",blue,"#eaf3fb",()=>{
  text(15,74,"Mean expression by pseudotime rank",18,navy,600);
  const matrix=genes.map(g=>{
    const means=lineages.flatMap(l=>bins(l,24).map(b=>average(g,b)));
    const mid=mean(means),sd=Math.sqrt(mean(means.map(v=>(v-mid)**2)));
    return means.map(v=>.5+(v-mid)/(4*sd));
  });
  genes.forEach((g,i)=>text(88,123+i*13.2,g,13.6,navy,500,"end"));
  [0,1].forEach(k=>{
    const x=97+k*173;
    center(x+84,101,"Lineage "+(k+1)+"  →",16,k?plum:teal,700);
    tiles(matrix.map(r=>r.slice(k*24,k*24+24)),x,112,7,13.2,heat);
  });
  text(15,395,"Row z-score",15,grey);
  text(137,395,"−2",15,grey,400,"end");
  tiles([heat.map((_,i)=>i/10)],145,383,13,13,heat);
  text(295,395,"+2",15,grey);
  text(435,395,"24 bins / path",15,grey,400,"end");
});

// Arrow tips terminate at the predicted target. Separate ports keep reciprocal edges visible.
const network=methods.find(m=>m.name==="GENIE3").top;
const hit=e=>truth.has(benchmarkEdgeKey(e.source,e.target));
panel(476,155,548,545,"B","Inferred regulatory network",teal,"#e4f5f2",()=>{
  center(274,71,"GENIE3  ·  50 highest absolute edge weights",18,navy,600);
  const radius=151, step=2*Math.PI/genes.length;
  const angle=g=>genes.indexOf(g)*step-Math.PI/2;
  const pos=(a,r)=>[274+Math.cos(a)*r,286+Math.sin(a)*r];
  const arc=(a,b,r)=>"M"+xy(...pos(a,r))+"A"+r+","+r+" 0 0 1 "+xy(...pos(b,r));
  const outgoing=genes.map(g=>network.filter(e=>e.source===g).length);
  const maximum=Math.max(...outgoing);
  const ports=(g)=>network.filter(e=>e.source===g || e.target===g).sort((a,b)=>{
    const offset=e=>(angle(e.source===g?e.target:e.source)-angle(g)+2*Math.PI)%(2*Math.PI);
    return offset(b)-offset(a);
  });
  function port(e,g) {
    const edges=ports(g);
    return angle(g)+step*.82*((edges.indexOf(e)+.5)/edges.length-.5);
  }
  for(const e of [...network].sort((a,b)=>Number(hit(a))-Number(hit(b)))) {
    const a=port(e,e.source), b=port(e,e.target);
    const color=hit(e)?teal:"#879ec1";
    const start=pos(a,radius), end=pos(b,radius-9);
    const d="M"+xy(...start)+"C"+xy(...pos(a,58))+" "+xy(...pos(b,58))+" "+xy(...end);
    line(d,color,hit(e)?3.5:2.25,'opacity="'+(hit(e) ? .87 : .52)+'"');
    add('<path fill="'+color+'" d="'+poly([pos(b-.028,radius-10),pos(b,radius),pos(b+.028,radius-10)])+'Z"/>');
  }
  genes.forEach((g,i)=>{
    const a=angle(g);
    line(arc(a-step*.47,a+step*.47,158),"#274e6b",10);
    const h=22*outgoing[i]/maximum;
    if(h>0) line(arc(a-step*.43,a+step*.43,round(166+h/2)),teal,h);
    const [x,y]=pos(a,199);
    const rotation=i*360/genes.length-(Math.sin(a)>0?180:0);
    add('<g transform="translate('+xy(x,y)+') rotate('+round(rotation)+')">');
    center(0,5,g,g.length>6?12.5:15,navy,700);
    add('</g>');
  });
  const count=network.filter(hit).length;
  line("M23 512h26",teal,4);text(56,518,count+" in reference",16,navy,600);
  line("M188 512h26","#879ec1",3);text(221,518,(network.length-count)+" absent",16,navy);
  [6,13,19].forEach((h,i)=>box(313+i*6,520-h,4,h,teal));
  text(340,518,"Outgoing links (0–"+maximum+")",16,navy);
});

panel(1036,155,450,418,"C","Lineage dynamics",plum,"#f0ecf8",()=>{
  text(15,75,"Slingshot embedding",18,navy,600);
  const colors=[teal,plum,"#c28a35"];
  const coord=(x,y)=>[186+(Number(x)+3.65)*26,92+(3.65-y)*26];
  const clouds=[[],[],[]];
  for(const [id,x,y] of embedding) {
    const [a,b]=times.get(id);
    clouds[isNaN(a)?1:isNaN(b)?0:2].push(coord(x,y));
  }
  clouds.forEach((pts,i)=>{
    scatter(pts,colors[i],3.8,.58);
    point(23,126+i*34,5,colors[i]);
    text(37,132+i*34,["Path 1 only","Path 2 only","Shared"][i]+" ("+pts.length+")",15,navy);
  });
  [0,1].forEach(k=>{
    const pts=curves.filter(r=>r[0]==="PseudoTime"+(k+1)).map(r=>coord(r[2],r[3]));
    line(poly(pts),"white",4);line(poly(pts),colors[k],2.3);
  });
  line("M15 257H435",grid);
  text(15,283,"Binned means",17,navy,600);
  line("M227 278h21",blue,3);text(255,283,"SOX9",15,navy);
  line("M334 278h21",rose,3);text(362,283,"FOXL2",15,navy);
  const profiles=lineages.map(l=>["SOX9","FOXL2"].map(g=>bins(l,24).map(b=>average(g,b))));
  const ymax=Math.ceil(Math.max(...profiles.flat(2)));
  profiles.forEach((values,k)=>{
    const x=38+212*k;
    [0,ymax/2,ymax].forEach(v=>{
      const y=371-v*71/ymax;
      line("M"+x+" "+y+"h178",grid);
      text(x-6,y+5,v,13,grey,400,"end");
    });
    values.forEach((series,j)=>{
      const pts=series.map((v,i)=>[x+i*178/23,371-v*71/ymax]);
      line(poly(pts),j?rose:blue,2.5);
      scatter(pts,j?rose:blue,4,1);
    });
    center(x+89,398,"Lineage "+(k+1)+" pseudotime →",15,colors[k],600);
  });
});

panel(14,585,450,430,"D","Agreement across methods",blue,"#eaf3fb",()=>{
  const palette=["#edf5f9","#d8eaf2","#badae8","#96c9db","#73b4cb","#4a97b5","#307ca0","#20618d","#194a76","#112f52"];
  const similarities=methods.map(a=>methods.map(b=>{
    const both=[...a.keys].filter(key=>b.keys.has(key)).length;
    return both/(a.keys.size+b.keys.size-both);
  }));
  text(15,75,"Top 50 ordered pairs per method¹",18,navy,600);
  center(145,103,"Runs",15,grey,600);
  center(306,103,"Pairwise Jaccard index",15,grey,600);
  methods.forEach((m,i)=>{
    const y=113+19.5*i;
    text(14,y+14,m.name,14.8,navy,500);
    box(126,y+3,7.5*m.runs,12,i<6?"#52a9a5":"#9480ba",2);
    text(188,y+14,m.runs,14,grey,500,"end");
  });
  tiles(similarities,198,113,18.4,19.5,palette);
  line("M13 229.7H438","#fff",2);
  line("M308 113V366","#fff",2);
  box(15,381,10,10,"#52a9a5");text(32,391,"No order required",14,navy);
  box(15,403,10,10,"#9480ba");text(32,414,"Pseudotime required",14,navy);
  tiles([palette.map((_,i)=>i/9)],253,382,14,12,palette);
  center(253,413,"0",14,grey);center(323,413,"0.5",14,grey);center(393,413,"1",14,grey);
});

panel(476,712,548,303,"E","Reference benchmarking",rust,"#fdf0e6",()=>{
  const selected=["GENIE3","GRNBoost2","SCODE"].map(n=>methods.find(m=>m.name===n));
  const colors=[teal,plum,rust];
  ["pr","roc"].forEach((key,i)=>{
    const x=47+264*i,w=211,h=121;
    center(x+w/2,74,i?"ROC":"Precision–recall",17,navy,600);
    for(let j=0;j<=4;j++){
      line("M"+xy(x+w*j/4,86)+"v121M"+xy(x,86+h*j/4)+"h211",grid);
      if(j%2===0){
        text(x-7,212-h*j/4,j/4,13,grey,400,"end");
        center(x+w*j/4,224,j/4,13,grey);
      }
    }
    line(i?"M"+x+" 207l211 -121":"M"+xy(x,207-h*truth.size/possibleEdges)+"h211",grey,1.6,'stroke-dasharray="5 4"');
    selected.forEach(({metrics},k)=>line(poly(metrics[key].map(p=>[x+w*p.x,207-h*p.y])),colors[k],2.25));
    center(x+w/2,242,i?"False positive rate":"Recall",14,navy);
    add('<g transform="translate('+(x-33)+' 146) rotate(-90)">');
    center(0,0,i?"Recall":"Precision",14,navy);add("</g>");
  });
  selected.forEach(({name,metrics},i)=>{
    const x=15+i*135;
    line("M"+x+" 262h18",colors[i],3);
    text(x+24,267,name,15,colors[i],700);
    text(x,288,metrics.auprc.toFixed(2)+" / "+metrics.auroc.toFixed(2),15,navy);
  });
  line("M421 262h18",grey,1.6,'stroke-dasharray="5 3"');
  text(445,267,"Chance",15,grey);
  text(419,288,"PR / ROC area",14,grey);
});

panel(1036,585,450,430,"F","In silico perturbation",plum,"#f0ecf8",()=>{
  text(15,75,"CellOracle  ·  FOXL2 set to zero",18,navy,600);
  const map=(x,y)=>[15+(x+5.6)*8,92+(15-y)*8];
  scatter(shift.embedding_points.map(p=>map(p.x,p.y)),"#a1b4d5",4,.58);
  const vectors=[];
  // Thin the native grid and use unit arrows to show direction alone.
  const xs=[...new Set(shift.grid_vectors.map(v=>v.x))].sort((a,b)=>a-b);
  const ys=[...new Set(shift.grid_vectors.map(v=>v.y))].sort((a,b)=>a-b);
  for(const {x,y,dx,dy} of shift.grid_vectors) {
    if(xs.indexOf(x)%2 || ys.indexOf(y)%2 || !Math.hypot(dx,dy)) continue;
    const [a,b]=map(x,y), angle=Math.atan2(-dy,dx);
    const end=(d,t=0)=>[a+d*Math.cos(angle+t),b+d*Math.sin(angle+t)];
    vectors.push(poly([end(-4),end(4)])+poly([end(2.8,-1),end(4),end(2.8,1)]));
  }
  line(vectors.join(""),plum,1.45);
  center(128,320,"Predicted shift direction",15,grey,600);
  const effects=shift.top_affected_genes.slice(0,6);
  center(344,109,"Mean change",16,navy,600);
  line("M370 119V285",grey);
  effects.forEach(({gene,mean_change:v},i)=>{
    const y=123+i*27;
    text(252,y+13,gene,14,navy);
    box(370+Math.min(0,v*78),y+1,Math.abs(v*78),14,v<0?rose:teal,1.5);
    text(437,y+13,v.toFixed(2),14,navy,400,"end");
  });
  box(251,309,11,11,rose); text(268,320,"Decrease",14,grey);
  box(350,309,11,11,teal); text(367,320,"Increase",14,grey);
  line("M15 338H435",grid);
  text(15,362,"Mean displacement magnitude",16,navy,600);
  [shift.mean_shift_magnitude,shift.mean_random_shift_magnitude].forEach((v,i)=>{
    const y=374+24*i;
    text(15,y+13,i?"Randomized":"Predicted",15,grey);
    box(123,y,411*v,15,i?"#a0adc2":plum,2);
    text(435,y+13,v.toFixed(3),15,navy,600,"end");
  });
});
text(16,1045,"¹ Pairs are ranked by absolute weight. Methods with fewer than 50 nonzero pairs use all available pairs.",16,grey);
text(1483,1045,"Example results from the BEELINE simulation",16,grey,600,"end");
add("</svg>");
const svg=markup.join("\n")+"\n";
assert(!/NaN|Infinity|undefined/.test(svg));
const file=path.join(__dirname,"../public/grnscope-analysis-overview.svg");
if(process.argv.includes("--check")) assert(fs.readFileSync(file,"utf8")===svg,"Regenerate the analysis overview");
else fs.writeFileSync(file,svg);
