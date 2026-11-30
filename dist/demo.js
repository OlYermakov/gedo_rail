/** Synthetic GEDO Rec project used by the "demo example" button and the method page.
 * A gently curving, slightly rising track with varying cant; no real survey data. */
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export function demoXML({project = 'Demo', station = 'Demo'} = {}) {
  const points = Array.from({length: 36}, (_, i) => {
    const s = i * 1.1, E = 5000 + 0.35 * s + 0.002 * s * s, N = 10000 + 0.93 * s, H = 120 + 0.002 * s;
    const dx = E - 5000, dy = N - 10000, dz = H - 120, D = Math.hypot(dx, dy, dz);
    const az = Math.atan2(dx, dy) * 200 / Math.PI, z = D ? Math.acos(dz / D) * 200 / Math.PI : 100;
    return `<PointRecord><Name>D${100 + i}</Name><Deleted>False</Deleted><Classification>Normal</Classification><LineName>DEMO</LineName><ComputedGrid><East>${E}</East><North>${N}</North><Elevation>${H}</Elevation></ComputedGrid><Circle><HorizontalCircle>${az}</HorizontalCircle><VerticalCircle>${z}</VerticalCircle><EDMDistance>${D + 0.035}</EDMDistance></Circle><SensorValues><Gauge>${1.435 + 0.001 * Math.sin(i * 0.2)}</Gauge><Inclination>${3 * Math.sin(i * 0.1)}</Inclination><TrueChainage>${s}</TrueChainage></SensorValues></PointRecord>`;
  }).join('');
  return `<?xml version="1.0"?><JOBFile product="GEDO Rec" jobName="${esc(project)}" version="2.4.2.0"><Fieldbook><UnitsRecord><Distance>Metres</Distance><Angles>Gons</Angles></UnitsRecord><StationRecord ID="DEMO"><Name>${esc(station)}</Name><ScaleFactor>1</ScaleFactor><Orientation>0</Orientation><InstrumentHeight>0</InstrumentHeight><Grid><East>5000</East><North>10000</North><Elevation>120</Elevation></Grid></StationRecord><TargetRecord><TargetHeight>0.1</TargetHeight><PrismConstant>-0.035</PrismConstant><TargetType>1</TargetType></TargetRecord><TrolleyRecord ID="DEMO"><Name>GedoCE_2.0</Name><Version>2.0</Version><FixSide><VerticalOffset>0.11</VerticalOffset><HorizontalOffset>-0.0004</HorizontalOffset></FixSide></TrolleyRecord><AlignmentRecord><CantBase>1.5</CantBase><ReferenceGauge>1.435</ReferenceGauge></AlignmentRecord><TrolleyOriRecord><FixSide>Left</FixSide><PrismSide>Left</PrismSide><HeightRefSide>Left</HeightRefSide><Chainage>Ascending</Chainage></TrolleyOriRecord>${points}</Fieldbook></JOBFile>`;
}
