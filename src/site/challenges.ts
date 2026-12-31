export const challenges = [
  {
    id:'tether-strength', area:'Materials', title:'What strength survives the joint?',
    summary:'Measure how much of a line’s strength remains after adding a termination. The answer sets the mass of tether needed to carry a payload.',
    baseline:'The 220 km simulation assumes a 1.4665 MJ/kg working limit per structural fibre mass and 0.01 s of Kelvin–Voigt damping. The line went slack after release when we set damping to zero.',
    task:'Compare joined and unjoined specimens under preload. Record vibration decay and failure force. Divide force by structural fibre kg/m and report the full assembly kg/m separately. Apply the safety factor once to measured retained strength.',
    evidence:'Failure load (N), fibre and finished line mass (kg/m), damping, termination, conditioning, sample count and safety factor',
    decision:'If the lower bound falls below the requirement, rerun the mass budget with that value. A shortfall tells us how much to change the payload or the line design.',
    tool:'Inspect the flexible line', href:'/reference-architecture/#design', source:'Material assumptions', reference:'/lab/method/#materials'
  },
  {
    id:'capture-load', area:'Capture', title:'Can the grapple absorb the closing motion?',
    summary:'Compare the energy in a missed velocity match with the available stopping distance and the peak force the attachment can take.',
    baseline:'The 220 km swing assumes perfect arrival. Even then the peak line load reaches 92% of the working limit. The capture calculator estimates the extra stopping force from an arrival error. A low average can hide a damaging spike.',
    task:'Run one case in the capture study. Compare it with a measured force–displacement curve at the same closing speed and direction. Integrate the loading curve over the usable stroke, then check peak force and rebound separately.',
    evidence:'Case link, support conditions, closing speed (m/s), stroke (m), force samples (N), attachment limit (N) and rebound speed',
    decision:'A candidate must absorb the required energy within the available travel while staying below the force limit. Either shortfall narrows the allowed approach speed.',
    tool:'Run the capture calculation',href:'/lab/capture/',source:'Prior grapple research',reference:'/lab/capture/#sources'
  },
  {
    id:'orbit-recovery',area:'Recovery',title:'Can the skyhook repeat the flight?',
    summary:'Check whether the facility can restore its orbit and rotation before the next pickup with the power or propellant available.',
    baseline:'A rigid 300 km arm repeated three ideal cycles but exceeded its working limit in a flexible simulation. The 220 km arm has passed one flexible swing.',
    task:'Start with the 220 km inputs. Model three 10 t lifts with a 300 t dry ceiling. Carry fuel and vibration forward, track the inbound cargo separately and test a missed pickup. Compare the next encounter, clearance, line tension and resources used.',
    evidence:'Inputs and controls, position and velocity errors, spin, peak load and slack, elapsed time, power and propellant',
    decision:'Report the first failed constraint or show a fourth matched encounter with margins and a complete actuator budget.',
    tool:'Get the 220 km inputs',href:'/reference-architecture/#design',source:'Rigid recovery results',reference:'/reference-architecture/#recovery'
  },
  {
    id:'line-damage',area:'Survivability',title:'How does a damaged line share its load?',
    summary:'Find out how much tension neighboring strands take when one path in a multiline tether loses its load.',
    baseline:'The ideal mass budget treats a line as a continuous member. It cannot resolve the transient loads in individual strands or prove that redundancy works.',
    task:'Compare an intact sample with a documented single-path failure using published measurements or a transient structural model. Keep the end supports and initial tension identical. Plot the most heavily loaded surviving strand against time.',
    evidence:'Line geometry, pretension (N), boundary conditions, time resolution, peak strand load (N), residual capacity and uncertainty',
    decision:'Compare peak strand load with allowable load after derating. Report any secondary failures and the time available for load redistribution.',
    tool:'Inspect the reference design',href:'/reference-architecture/',source:'Tethers in Space Handbook',reference:'/research/library/#tethers-in-space-handbook'
  },
  {
    id:'lunar-clearance',area:'Lunavator',title:'Where does the lunar tip clear the terrain?',
    summary:'Test how local elevation and timing error change the margin for a low pass above the Moon.',
    baseline:'The lunar model uses a spherical surface. Its reported clearance is relative to that reference sphere. A landing site needs a terrain comparison in the same coordinate system.',
    task:'Choose a simulated low pass and a candidate ground track. Align the terrain data and model to a common radius and time base. Subtract terrain elevation along the track and repeat with earlier and later arrival times.',
    evidence:'Design file, terrain source and vertical datum, coordinates, timing offsets (s), minimum clearance (m) and location',
    decision:'Report the earliest and latest arrivals that preserve the stated clearance. Identify where terrain data are too coarse to decide.',
    tool:'Fly the lunavator',href:'/lab/lunar/',source:'Lunar model assumptions',reference:'/lab/lunar/method/'
  },
  {
    id:'phobos-reach',area:'Phobos',title:'How far toward Mars can the lower arm reach?',
    summary:'Compare the usable reach of a radial tether with the limits imposed by tension, material strength and clearance above Mars.',
    baseline:'The Phobos study starts with a 1,250 km lower arm. The much longer arm shown in Expeditions is an illustrative target. Its appearance in the game does not establish structural feasibility.',
    task:'Choose the inward release in Flight Studio. Compare arm lengths with fixed material, cross section and payload. Record the unloaded and loaded cases. Check clearance along the released trajectory separately from the height of the berth.',
    evidence:'Design file, arm lengths (km), payload (t), minimum tension (N), peak stress (MPa), safety factor and Mars clearance (km)',
    decision:'Bracket the first arm length that loses tension, exceeds allowable stress or breaks the clearance requirement. A failed case is useful evidence.',
    tool:'Compare Phobos arm lengths',href:'/lab/phobos/',source:'Anchor loads and orbital energy',reference:'/lab/phobos/method/'
  },
  {
    id:'collector-heat',area:'Dyson swarm',title:'How much usable power can a hot panel produce?',
    summary:'Compare collector area at two solar distances while accounting for the loss of electrical efficiency at high temperature.',
    baseline:'The collector study estimates steady operating temperature and electrical output. Its assumed efficiency and optical properties can be replaced with measurements for a particular panel.',
    task:'Choose a target electrical output and keep it fixed. Export two cases at different solar distances. Repeat with measured efficiency at each operating temperature and check the rated temperature limit.',
    evidence:'Case links or CSV files, solar distance (AU), panel temperature (K), efficiency, absorptance, emissivity, output (W/m²) and required area (m²)',
    decision:'Report whether moving inward still reduces the area needed for the same output within the thermal limit. Flag any extrapolation beyond measured temperatures.',
    tool:'Compare collector cases',href:'/research/dyson-swarm/',source:'Swarm research and references',reference:'/research/'
  }
];
