import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser as XMLDOMParser} from '@xmldom/xmldom';
import {
  parseXML, calculate, segments, writeGSI, readGSI, writeCSV,
  parseReference, compare, millimeters, POINT_CODE, windowSize, WINDOW_SPAN,
} from '../dist/engine.js';

// Synthetic observations below are invented and contain no survey-project data.
// This adapter is used only in Node; deployed code uses native browser DOMParser.
globalThis.DOMParser=class extends XMLDOMParser {
  constructor() {super({onError(level,message) {throw new Error(`${level}: ${message}`);}});}
};
const near=(actual,expected,tolerance=1e-10)=>assert.ok(
  Math.abs(actual-expected)<=tolerance,`Expected ${actual} to be within ${tolerance} of ${expected}`,
);
function syntheticXML({count=7,positions,grade=0,inclination=0,gauge=1.5,chainage='Ascending',excluded=false,fix='Left',heightRef='Left',chainages,lateral}={}) {
  const distances=positions||Array.from({length:count},(_,i)=>i);
  const points=distances.map((s,i)=>{
    const E=1000+(lateral?.[i]??0),N=2000+s,H=100+grade*s;
    const distance=Math.hypot(10+s,H-110);
    const zenith=Math.acos((H-110)/distance)*200/Math.PI;
    return `<PointRecord><Name>S${i+1}</Name><LineName>SYNTHETIC</LineName><Classification>Normal</Classification><Deleted>False</Deleted>
      <ComputedGrid><East>${E}</East><North>${N}</North><Elevation>${H}</Elevation></ComputedGrid>
      <Circle><HorizontalCircle>0</HorizontalCircle><VerticalCircle>${zenith}</VerticalCircle><EDMDistance>${distance+.035}</EDMDistance></Circle>
      <SensorValues><Gauge>${gauge}</Gauge><Inclination>${inclination}</Inclination><TrueChainage>${chainages?chainages[i]:chainage==='Descending'?-s:s}</TrueChainage></SensorValues></PointRecord>`;
  }).join('');
  const control=excluded?'<PointRecord><Name>CONTROL</Name><Classification>Control</Classification><Deleted>False</Deleted></PointRecord><PointRecord><Name>DELETED</Name><Deleted>True</Deleted></PointRecord>':'';
  return `<?xml version="1.0"?><JOBFile product="GEDO Rec" jobName="Synthetic test only" version="2.4.2.0"><Fieldbook>
    <UnitsRecord><Distance>Metres</Distance><Angles>Gons</Angles></UnitsRecord>
    <WeatherRecord><Active>False</Active></WeatherRecord>
    <StationRecord ID="ST"><Name>SYNTHETIC STATION</Name><Grid><East>1000</East><North>1990</North><Elevation>110</Elevation></Grid><Orientation>0</Orientation><ScaleFactor>1</ScaleFactor><InstrumentHeight>0</InstrumentHeight></StationRecord>
    <TargetRecord><TargetHeight>0.1</TargetHeight><PrismConstant>-0.035</PrismConstant><TargetType>1</TargetType></TargetRecord>
    <TrolleyRecord ID="TR"><Name>GedoCE_2.0</Name><Version>2.0</Version><FixSide><HorizontalOffset>0</HorizontalOffset><VerticalOffset>0.2</VerticalOffset></FixSide></TrolleyRecord>
    <AlignmentRecord><CantBase>1.5</CantBase><ReferenceGauge>1.435</ReferenceGauge></AlignmentRecord>
    <TrolleyOriRecord><FixSide>${fix}</FixSide><PrismSide>${fix}</PrismSide><HeightRefSide>${heightRef}</HeightRefSide><Chainage>${chainage}</Chainage></TrolleyOriRecord>
    ${control}${points}</Fieldbook></JOBFile>`;
}
const straight=()=>calculate(parseXML(syntheticXML()).points);
function tableCSV(text) {
  const [header,...lines]=text.replace(/^\uFEFF/,'').trimEnd().split('\r\n');
  const fields=header.split(';');
  return lines.map(line=>Object.fromEntries(line.split(';').map((value,i)=>[fields[i],value])));
}
function syntheticReference() {
  const header=['Name','Code',...['Links','Mitte','Rechts'].flatMap(side=>['Rechtsw.','Hochw.','Hoehe'].map(k=>`${k}(${side})[m]`)),'Cant','Gauge','Chainage','Line'];
  const settings=['Synthetic fixture only','Berechnung der Achse: D = gemessene Spurweite / 2','Lagebezug fuer Schienenpunkte: Schieneninnenkante','Hoehenbezug fuer Schienenpunkte: Schieneninnenkante'];
  const rows=Array.from({length:7},(_,i)=>[`S${i+1}`,'50',1000,2000+i,99.7,1000.75,2000+i,99.7,1001.5,2000+i,99.7,0,1500,i,'SYNTHETIC'].join(','));
  return '\uFEFF'+[...settings,header.join(','),...rows].join('\r\n')+'\r\n';
}

test('straight northbound track has known absolute L/C/R geometry and code 50',()=>{
  const parsed=parseXML(syntheticXML({excluded:true}));
  assert.deepEqual(parsed.excluded,['CONTROL','DELETED']);
  assert.equal(parsed.metadata.count,7);
  assert.equal(parsed.metadata.project,'Synthetic test only');
  assert.deepEqual(parsed.metadata.lines,['SYNTHETIC']);
  const {rows,breaks}=calculate(parsed.points);
  assert.deepEqual(breaks,[]);assert.equal(rows.length,21);
  for(let i=0;i<7;i++)for(const [offset,side,east] of [[0,'L',1000],[1,'C',1000.75],[2,'R',1001.5]]) {
    const row=rows[i*3+offset];
    assert.equal(row.point,`S${i+1}${side}`);assert.equal(row.code,'50');
    near(row.E,east);near(row.N,2000+i);near(row.H,99.7);
    near(row.cant_mm,0);near(row.gauge_mm,1500);near(row.grade,0);
  }
  for(const p of parsed.points)for(const residual of p.raw_residual)near(residual,0,1e-8);
});

test('nonuniform measurement spacing preserves straight geometry and endpoint windows',()=>{
  const positions=[0,.4,1.3,2,3.8,5.1,7];
  const {rows}=calculate(parseXML(syntheticXML({positions})).points);
  for(let i=0;i<positions.length;i++)near(rows[i*3].N,2000+positions[i]);
  // ~1 m spacing: the window takes every node that fits into 12 m, here all seven sections
  assert.equal(rows[0].window,'S1|S2|S3|S4|S5|S6|S7');
  assert.equal(rows.at(-1).window,'S1|S2|S3|S4|S5|S6|S7');
  // 3 m spacing keeps five-node windows that slide along the segment
  const wide=calculate(parseXML(syntheticXML({positions:[0,2.9,5.8,8.7,11.6,14.5,17.4]})).points).rows;
  assert.equal(wide[0].window,'S1|S2|S3|S4|S5');
  assert.equal(wide.at(-1).window,'S3|S4|S5|S6|S7');
});

test('direction window holds as many nodes as fit into 12 m: 5 to 11, odd',()=>{
  const nodes=(step,count=40)=>Array.from({length:count},(_,i)=>i*step);
  for(const [step,size] of [[0.5,11],[1,11],[1.2,11],[1.5,9],[2,7],[2.4,5],[3,5],[10,5]]) assert.equal(windowSize(nodes(step)),size,`${step} m`);
  assert.equal(windowSize(nodes(1,8)),7); assert.equal(windowSize(nodes(1,5)),5);
  assert.equal(WINDOW_SPAN,12);
});

test('known 30 degree cant distinguishes the 1500 mm cant base from actual gauge',()=>{
  const {rows}=calculate(parseXML(syntheticXML({inclination:100/3,gauge:1.4})).points);
  const [left,center,right]=rows;
  near(left.E,1000.15);near(left.H,99.74019237886467);
  near(right.E,1001.3624355652982);near(right.H,100.44019237886467);
  near(center.H,100.09019237886467);near(left.cant_mm,750);
  near((right.H-left.H)*1000,700,1e-8);
  near(Math.hypot(right.E-left.E,right.N-left.N,right.H-left.H),1.4);
});

test('negative cant reverses rail height difference and preserves middle height',()=>{
  const {rows}=calculate(parseXML(syntheticXML({inclination:-100/3,gauge:1.4})).points);
  near(rows[0].E,999.85);near(rows[0].cant_mm,-750);
  near((rows[2].H-rows[0].H)*1000,-700,1e-8);
  near(rows[1].H,(rows[0].H+rows[2].H)/2);
});

test('first-order longitudinal grade correction and descending chainage retain passage sides',()=>{
  const {rows}=calculate(parseXML(syntheticXML({grade:.01,chainage:'Descending'})).points);
  for(let i=0;i<7;i++) {
    near(rows[i*3].N,2000+i+.003);
    near(rows[i*3].H,99.7+.01*i);
    near(rows[i*3].grade,.01);
    near(rows[i*3+2].E-rows[i*3].E,1.5);
  }
});

test('every export selection writes five 23-character words with fixed numeric WI71 code',()=>{
  const {rows}=straight();
  for(const selection of ['L','C','R','LR','LCR']) {
    const selected=rows.filter(row=>selection.includes(row.side));
    const output=writeGSI(selected);
    assert.ok(output.endsWith(' \r\n'));
    const lines=output.split('\r\n').filter(Boolean);
    assert.equal(lines.length,selected.length);
    for(const line of lines) {
      const words=line.slice(1).trim().split(' ');
      assert.equal(words.length,5);
      assert.ok(words.every(word=>word.length===23));
      assert.equal(words[4],'71....+0000000000000050');
    }
    const decoded=readGSI(output);
    assert.deepEqual(decoded.map(p=>p.point),selected.map(p=>p.point));
    assert.ok(decoded.every(p=>p.code==='50'));
  }
});

test('literal GSI representation, negative half rounding and legacy four-word reading',()=>{
  assert.equal(POINT_CODE,'50');
  const coded='*110001+0000000000000P1L 81..00-0000000000123457 82..00+0000000000000001 83..00+0000000000012346 71....+0000000000000050 \r\n';
  assert.equal(writeGSI([{point:'P1L',E:-123.4565,N:.0005,H:12.3455,code:'99'}]),coded);
  assert.deepEqual(readGSI(coded),[{point:'P1L',E:-123457n,N:1n,H:12346n,code:'50'}]);
  assert.deepEqual(readGSI(coded.replace(' 71....+0000000000000050','')),[{point:'P1L',E:-123457n,N:1n,H:12346n}]);
  assert.equal(millimeters(-.0005),-1n);assert.equal(millimeters(.0005),1n);
  for(const changed of [coded.replace('71....+','71....-'),coded.replace('71....+','72....+'),coded.replace('0050','005A'),coded.replace('71....+0000000000000050','71....+0000000000000050 71....+0000000000000050')]) assert.throws(()=>readGSI(changed));
});

test('CSV download has stable schema, BOM, absolute coordinates and code 50',()=>{
  const {rows}=straight(),text=writeCSV(rows),parsed=tableCSV(text);
  assert.ok(text.startsWith('\uFEFFname;point;code;side;line;chainage_m;gauge_mm;cant_mm;E;N;H;segment;grade;tE;tN;window\r\n'));
  assert.equal(parsed.length,21);
  assert.ok(parsed.every(row=>row.code==='50'));
  assert.equal(parsed[0].point,'S1L');near(Number(parsed[0].H),99.7);
});

test('independent synthetic reference reports zero residual and detects a known 2 mm outlier',()=>{
  const {rows}=straight(),text=syntheticReference(),reference=parseReference(text);
  const qc=compare(rows,reference);
  assert.equal(qc.summary.points,21);assert.equal(qc.summary.railPoints,14);
  assert.equal(qc.summary.over1mm,0);near(qc.summary.maxXY,0);near(qc.summary.maxH,0);
  const changed=rows.map(row=>row.point==='S4R'?{...row,E:row.E+.002}:row);
  const outlier=compare(changed,reference);
  near(outlier.summary.maxXY,2,1e-7);assert.equal(outlier.summary.over1mm,1);
  assert.deepEqual(outlier.stats.R.XY_gt_1mm.map(row=>row.point),['S4R']);
  assert.throws(()=>compare(rows.slice(0,-1),reference));
  assert.throws(()=>parseReference(text.replace('gemessene Spurweite','Sollspurweite')));
});

test('unsupported orientation, units, scale and namespace fail before calculation',()=>{
  const xml=syntheticXML();
  for(const changed of [
    xml.replace('<PrismSide>Left','<PrismSide>Right'),
    xml.replace('<FixSide>Left','<FixSide>Right'),
    xml.replace('<HeightRefSide>Left','<HeightRefSide>Middle'),
    xml.replace('<Distance>Metres','<Distance>Feet'),
    xml.replace('<Angles>Gons','<Angles>Radians'),
    xml.replace('<ScaleFactor>1</ScaleFactor>','<ScaleFactor>0.99</ScaleFactor>'),
    xml.replace('<JOBFile ','<JOBFile xmlns="urn:unsupported" '),
    xml.replace('<Active>False','<Active>True'),
  ]) assert.throws(()=>parseXML(changed));
});

test('malformed, incomplete, duplicate, nonfinite and DTD documents are rejected',()=>{
  const xml=syntheticXML();
  for(const changed of [
    '', 'not XML', xml.replace('</JOBFile>',''),
    xml.replace('<Gauge>1.5</Gauge>',''),
    xml.replace('<Gauge>1.5</Gauge>','<Gauge>NaN</Gauge>'),
    xml.replace('<Gauge>1.5</Gauge>','<Gauge>0</Gauge>'),
    xml.replace('<Name>S2</Name>','<Name>S1</Name>'),
    '<!DOCTYPE JOBFile [<!ENTITY x SYSTEM "file:///private-example">]><JOBFile product="GEDO Rec"><Fieldbook>&x;</Fieldbook></JOBFile>',
  ]) assert.throws(()=>parseXML(changed));
});

test('gaps split into independent valid segments; repeats and short segments fail',()=>{
  const points=parseXML(syntheticXML({positions:[0,1,2,3,4,10,11,12,13,14]})).points;
  const split=calculate(points);
  assert.equal(split.breaks.length,1);
  assert.deepEqual(split.breaks[0],['S5','S6','gap']);
  assert.deepEqual([...new Set(split.rows.map(row=>row.segment))],[1,2]);
  assert.equal(split.rows.length,30);
  assert.throws(()=>calculate(points.slice(0,4)));
  assert.throws(()=>calculate(points.slice(0,6)));
  const duplicated=[points[0],{...points[1],p:[...points[0].p]},...points.slice(2)];
  assert.throws(()=>segments(duplicated));assert.throws(()=>calculate(points,0));
});

test('GSI rejects ambiguous identifiers, nonfinite coordinates and duplicate output names',()=>{
  const valid={point:'P1L',E:1,N:2,H:3};
  for(const point of ['0001','more-than-16-characters','rail/1','рельс']) assert.throws(()=>writeGSI([{...valid,point}]));
  assert.throws(()=>writeGSI([valid,valid]));assert.throws(()=>writeGSI([{...valid,H:NaN}]));
  assert.throws(()=>writeGSI([{...valid,E:Infinity}]));assert.throws(()=>writeGSI([]));
});

test('turned trolley (prism above the right rail) has known geometry; cant follows the height-reference rail',()=>{
  const gon=2, theta=gon*Math.PI/200, h=0.3, g=1.5; // h = VerticalOffset 0.2 + TargetHeight 0.1, d = 0
  for(const heightRef of ['Left','Right']) {
    const {rows}=calculate(parseXML(syntheticXML({fix:'Right',heightRef,inclination:gon,gauge:g})).points);
    for(let i=0;i<7;i++) {
      const [L,C,R]=rows.slice(3*i,3*i+3);
      // northbound, n points east; turned trolley: the sensor reads -tilt, prism sits above R
      near(R.E,1000-h*Math.sin(theta),1e-9); near(R.N,2000+i,1e-9); near(R.H,100-h*Math.cos(theta),1e-9);
      near(L.E,R.E-g*Math.cos(theta),1e-9); near(L.H,R.H+g*Math.sin(theta),1e-9);
      near(C.E,(L.E+R.E)/2,1e-9); near(C.H,(L.H+R.H)/2,1e-9);
      near(L.cant_mm,(heightRef==='Left'?-1:1)*1500*Math.sin(theta),1e-9);
    }
  }
  const left=calculate(parseXML(syntheticXML({heightRef:'Right',inclination:gon})).points).rows;
  near(left[0].cant_mm,-1500*Math.sin(theta),1e-9); // other rail (L) above the reference rail (R)
  near(left[2].H-left[0].H,g*Math.sin(theta),1e-9); // heights themselves do not depend on the height reference
});

test('prism and fixed side must agree',()=>{
  assert.throws(()=>parseXML(syntheticXML({fix:'Right'}).replace('<PrismSide>Right','<PrismSide>Left')),error=>error.code==='orientation');
});

test('a section whose chainage did not update is valid; a real reversal splits',()=>{
  const chainages=[0,1,2,2,4,5,6,7,8,9];
  const {rows,breaks}=calculate(parseXML(syntheticXML({positions:[0,1,2,3,4,5,6,7,8,9],chainages})).points);
  assert.deepEqual(breaks,[]); assert.equal(rows.length,30);
  const back=calculate(parseXML(syntheticXML({positions:[0,1,2,3,4,5,6,7,8,9],chainages:[0,1,2,3,4,3.5,6,7,8,9]})).points);
  assert.deepEqual(back.breaks.map(b=>b.join(' ')),['S5 S6 chainage reversal']);
});

test('a re-measurement a few centimetres behind does not bend the direction',()=>{
  // S4 is measured again 4 cm behind S3 (same chainage): direction must stay exactly north
  const positions=[0,1,2,1.96,3,4,5,6,7];
  const {rows,merged}=calculate(parseXML(syntheticXML({positions,chainages:[0,1,2,2,3,4,5,6,7]})).points);
  assert.deepEqual(merged.map(m=>[m[0],m[1]]),[['S3','S4']]); near(merged[0][2],0.04,1e-9);
  for(const row of rows) { near(row.tE,0,1e-9); near(row.tN,1,1e-9); }
  assert.equal(rows.length,27); // every section still gets its own coordinates
});

test('a prism far off the track line is left out and reported',()=>{
  const lateral=[0,0,0,0,1.5,0,0,0,0];
  const {rows,outliers}=calculate(parseXML(syntheticXML({count:9,lateral})).points);
  assert.deepEqual(outliers.map(o=>o[0]),['S5']); near(Math.abs(outliers[0][1]),1.5,1e-9);
  assert.ok(!rows.some(r=>r.name==='S5')); assert.equal(rows.length,24);
  for(const row of rows) near(row.tE,0,1e-9);
  // a smooth curve with realistic radius is never treated as an outlier
  const curve=Array.from({length:9},(_,i)=>(i*2.5)**2/(2*100)); // R = 100 m, 2.5 m spacing
  assert.deepEqual(calculate(parseXML(syntheticXML({count:9,positions:Array.from({length:9},(_,i)=>i*2.5),lateral:curve})).points).outliers,[]);
});
