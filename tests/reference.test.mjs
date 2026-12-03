import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DOMParser as XMLDOMParser} from '@xmldom/xmldom';
import {parseXML,calculate,writeGSI,readGSI,writeCSV,parseReference,compare,millimeters,POINT_CODE} from '../dist/engine.js';

// Development-only parser; runtime uses the browser's native DOMParser.
globalThis.DOMParser=class extends XMLDOMParser {
  constructor() { super({onError(level,message) { throw new Error(`${level}: ${message}`); }}); }
};
const fixtures=process.env.GEDO_FIXTURE_DIR;
if (!fixtures) throw new Error('Reference tests require GEDO_FIXTURE_DIR pointing to your locally extracted transfer archive (containing data/ and results/). These private fixtures are not included in the repository.');
const read=(path)=>readFileSync(resolve(fixtures,path),'utf8');
function csv(text,sep=';') {
  const output=[];let row=[],value='',quoted=false;
  text=text.replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"') { if(quoted&&text[i+1]==='"'){value+='"';i++;} else quoted=!quoted; }
    else if(c===sep&&!quoted){row.push(value);value='';}
    else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);output.push(row);row=[];value='';}
    else value+=c;
  }
  if(value||row.length){row.push(value);output.push(row);}
  return output;
}
function records(text) {const [heads,...rows]=csv(text);return rows.filter(r=>r[0]).map(r=>Object.fromEntries(heads.map((h,i)=>[h,r[i]])));}
const cases=[['A','251022-76686G-L.xml','251022-76686L.csv',51],['B','261011LH r.xml','261011_Gleis_R.csv',226]];
const results=new Map();
// The Python golden outputs use the original fixed 5-section direction window. The direction window now
// follows the section spacing (see windowSize in engine.js), which only moves points ALONG the track.
// Heights and positions across the track do not depend on the window and must still agree exactly.
for(const [tag,xmlName,referenceName,count] of cases) {
  test(`${tag}: heights and across-track positions agree with the Python golden output; along-track within 10 mm`,()=>{
    const parsed=parseXML(read(`data/${xmlName}`));
    assert.equal(parsed.points.length,count);
    assert.deepEqual(parsed.excluded,tag==='A'?['76021 (FP)']:[]);
    const calculated=calculate(parsed.points);
    assert.equal(calculated.rows.length,count*3);
    assert.equal(calculated.breaks.length,0);
    assert.deepEqual(calculated.outliers,[]); assert.deepEqual(calculated.merged,[]);
    const expected=records(read(`results/${tag}/coordinates.csv`));
    const maxima={H:0,across:0,along:0};
    for(let i=0;i<expected.length;i++) {
      const actual=calculated.rows[i],gold=expected[i];
      assert.equal(actual.code,'50',`${tag} ${actual.point}: fixed point code`);
      for(const key of ['name','point','side','line'])assert.equal(actual[key],gold[key],`${tag} ${i} ${key}`);
      const dE=actual.E-Number(gold.E),dN=actual.N-Number(gold.N),dH=actual.H-Number(gold.H);
      const across=Math.abs(dE*actual.tN-dN*actual.tE),along=Math.abs(dE*actual.tE+dN*actual.tN);
      maxima.H=Math.max(maxima.H,Math.abs(dH));maxima.across=Math.max(maxima.across,across);maxima.along=Math.max(maxima.along,along);
      assert.ok(Math.abs(dH)<=1e-5,`${tag} ${gold.point} H: ${dH} m`);
      assert.ok(across<=5e-5,`${tag} ${gold.point} across: ${across} m`);
      assert.ok(along<=0.010,`${tag} ${gold.point} along: ${along} m`);
    }
    console.log(`${tag} max new/golden difference in metres: ${JSON.stringify(maxima)}`);
    results.set(tag,{parsed,calculated,referenceName});
  });
  test(`${tag}: all five GSI selections add code 50; names and heights are byte-identical to the golden files`,()=>{
    const {calculated}=results.get(tag);
    for(const selection of ['L','C','R','LR','LCR']) {
      const rows=calculated.rows.filter(r=>selection.includes(r.side));
      const coded=writeGSI(rows);
      const lines=coded.split('\r\n').filter(Boolean);
      assert.equal(lines.length,rows.length);
      const golden=read(`results/${tag}/${selection}.gsi`).split('\r\n').filter(Boolean);
      assert.equal(golden.length,lines.length);
      lines.forEach((line,i)=>{
        const words=line.slice(1).trim().split(' '),old=golden[i].slice(1).trim().split(' ');
        assert.equal(words.length,5,`${tag}/${selection}: five words per block`);
        assert.equal(words[4],'71....+0000000000000050',`${tag}/${selection}: explicit WI71 point code`);
        assert.equal(words[0],old[0],`${tag}/${selection}: block number and point name`);
        assert.equal(words[3],old[3],`${tag}/${selection}: height word`);
      });
      const decoded=readGSI(coded);
      decoded.forEach((row,i)=>{for(const axis of ['E','N','H'])assert.equal(row[axis],millimeters(rows[i][axis]));assert.equal(row.code,'50');});
    }
  });
  test(`${tag}: comparison with GEDO Office: heights reproduce the golden statistics, across the track within 0.1 mm`,()=>{
    const {calculated}=results.get(tag);
    const qc=compare(calculated.rows,parseReference(read(`data/${referenceName}`)));
    const expected=JSON.parse(read(`results/${tag}/summary.json`));
    assert.equal(qc.rows.length,count*3); assert.deepEqual(qc.summary.unmatched,[]);
    for(const side of ['L','C','R']) {
      const actual=qc.stats[side],gold=expected.stats[side];
      assert.equal(actual.n,gold.n);
      for(const key of ['max_abs','rms'])assert.ok(Math.abs(actual.dH_mm[key]-gold.dH_mm[key])<1e-5,`${tag} ${side} dH_mm/${key}`);
      assert.deepEqual(actual.H_gt_1mm,gold.H_gt_1mm);
      assert.ok(actual.dAcross_mm.max_abs<=0.1,`${tag} ${side} across ${actual.dAcross_mm.max_abs} mm`);
      assert.deepEqual(actual.across_or_H_gt_1mm,[]);
    }
    console.log(`${tag} GEDO Office: max across ${qc.summary.maxAcross.toFixed(3)} mm, max along ${qc.summary.maxAlong.toFixed(2)} mm`);
  });
}

test('CSV download round-trips coordinates, point names, delimiters and BOM',()=>{
  const {calculated}=results.get('A');
  const text=writeCSV(calculated.rows);
  assert.ok(text.startsWith('\uFEFF'));
  const round=records(text);
  assert.equal(round.length,153);
  assert.equal(round[0].point,calculated.rows[0].point);
  assert.equal(Number(round[0].E),calculated.rows[0].E);
  assert.ok(round.every(row=>row.code==='50'));
});

test('GSI decimal half values round away from zero, including negative coordinates',()=>{
  const text=writeGSI([{point:'A1L',E:-123.4565,N:0.0005,H:12.3455}]);
  assert.equal(text,'*110001+0000000000000A1L 81..00-0000000000123457 82..00+0000000000000001 83..00+0000000000012346 71....+0000000000000050 \r\n');
});

test('GSI point code uses literal WI71 numeric profile and reader retains legacy compatibility',()=>{
  assert.equal(POINT_CODE,'50');
  const legacy='*110001+0000000000000P1L 81..00+0000000000001000 82..00+0000000000002000 83..00+0000000000003000 \r\n';
  const coded='*110001+0000000000000P1L 81..00+0000000000001000 82..00+0000000000002000 83..00+0000000000003000 71....+0000000000000050 \r\n';
  assert.equal(writeGSI([{point:'P1L',E:1,N:2,H:3,code:'99'}]),coded,'fixed export code overrides arbitrary row code');
  assert.deepEqual(readGSI(coded),[{point:'P1L',E:1000n,N:2000n,H:3000n,code:'50'}]);
  assert.deepEqual(readGSI(legacy),[{point:'P1L',E:1000n,N:2000n,H:3000n}]);
  for(const malformed of [
    coded.replace('71....+','72....+'),
    coded.replace('71....+','71...0+'),
    coded.replace('71....+','71....-'),
    coded.replace('0000000000000050','000000000000050'),
    coded.replace('0000000000000050','000000000000005A'),
    coded.replace('71....+0000000000000050','71....+0000000000000050 71....+0000000000000050'),
  ]) assert.throws(()=>readGSI(malformed));
});

test('GSI refuses unsupported, ambiguous or duplicated point identifiers and nonfinite values',()=>{
  const valid={point:'A1L',E:1,N:2,H:3};
  for(const point of ['0001','too-long-point-id-17','rail/1','рельс'])assert.throws(()=>writeGSI([{...valid,point}]));
  assert.throws(()=>writeGSI([valid,valid]));
  assert.throws(()=>writeGSI([{...valid,H:NaN}]));
  assert.throws(()=>writeGSI([{...valid,E:Infinity}]));
});

test('normal XML with unsupported orientation, units, geometry or namespace is rejected',()=>{
  const xml=read('data/251022-76686G-L.xml');
  for(const changed of [
    xml.replaceAll('<PrismSide>Left</PrismSide>','<PrismSide>Right</PrismSide>'),
    xml.replaceAll('<FixSide>Left</FixSide>','<FixSide>Right</FixSide>'),
    xml.replaceAll('<HeightRefSide>Left</HeightRefSide>','<HeightRefSide>Middle</HeightRefSide>'),
    xml.replace('<Distance>Metres</Distance>','<Distance>Feet</Distance>'),
    xml.replace('<Angles>Gons</Angles>','<Angles>Radians</Angles>'),
    xml.replace('<Gauge>1.4369</Gauge>','<Gauge>NaN</Gauge>'),
    xml.replace('<JOBFile ','<JOBFile xmlns="urn:unsupported" '),
    xml.replace('<ScaleFactor>1.000000</ScaleFactor>','<ScaleFactor>0.9999</ScaleFactor>'),
  ]) {
    assert.notEqual(changed,xml,'test mutation failed');
    assert.throws(()=>parseXML(changed));
  }
});

test('malformed documents, missing fields, DTD and external entities are rejected',()=>{
  const xml=read('data/251022-76686G-L.xml');
  const malformed=xml.replace('</JOBFile>','');
  const missing=xml.replace('<Gauge>1.4369</Gauge>','');
  assert.notEqual(missing,xml);
  for(const changed of [malformed,missing,'<!DOCTYPE JOBFile [<!ENTITY x SYSTEM "file:///etc/passwd">]><JOBFile product="GEDO Rec"><Fieldbook>&x;</Fieldbook></JOBFile>','<JOBFile>','not XML','']) assert.throws(()=>parseXML(changed));
});

test('repeated points and short segments fail; gaps split rather than bridge',()=>{
  const {parsed}=results.get('A');
  const points=parsed.points;
  assert.throws(()=>calculate(points.slice(0,4)));
  const repeat=[points[0],{...points[1],p:[...points[0].p]},...points.slice(2)];
  assert.throws(()=>calculate(repeat));
  const split=calculate([...points.slice(0,6),...points.slice(12)]);
  assert.equal(split.breaks.length,1);
  assert.equal(new Set(split.rows.map(r=>r.segment)).size,2);
  assert.equal(split.rows.length,(points.length-6)*3);
  assert.throws(()=>calculate(points,0));
});

test('reference settings, missing points, duplicate names and wrong line cannot validate',()=>{
  const xml=read('data/251022-76686G-L.xml');
  assert.throws(()=>parseXML(xml.replace('<Name>402</Name>','<Name>401</Name>')));
  const refText=read('data/251022-76686L.csv');
  assert.throws(()=>parseReference(refText.replace('gemessene Spurweite','Sollspurweite')));
  const {calculated}=results.get('A');
  const reference=parseReference(refText);
  assert.throws(()=>compare(calculated.rows.slice(0,-1),reference));
  assert.throws(()=>compare(calculated.rows.map((r,i)=>i===0?{...r,line:'other'}:r),reference));
});
