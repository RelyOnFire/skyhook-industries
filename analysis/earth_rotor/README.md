# Earth parking-orbit study

Calculated model, 31 December 2026. Run from this directory on Linux with Python 3, NumPy, SciPy and a C++17 compiler. The website renders saved samples. No solver runs in the browser.

```sh
build=$(mktemp -d)
g++ -std=c++17 -O3 -fno-math-errno -fPIC -shared flexible.cpp -o "$build/flex.so"
g++ -std=c++17 -O3 -fno-math-errno -fPIC -shared hub.cpp -o "$build/hub.so"
python3 replay.py "$build/flex.so" --coast
python3 cycles.py "$build/hub.so"
```

Omit `--coast` for the short test. Use `--write` to regenerate the one-second samples in `../../public/research/earth-rotor/loads.csv`. The two JSON files beside it hold the single-arm inputs. The electrodynamic comparison and the control schedules are in this directory. The numbers are SI except where units are explicit. Run the scripts only with the supplied inputs and compiled libraries. Their internal C interfaces use fixed buffer sizes.

## One flexible swing

A matching velocity still produces a tension transient as the 10 t payload attaches to the lowest tip. The tip starts 300 km above a spherical 6,371 km Earth. The release target is a bound staging energy of −1.018732 MJ/kg. The 300 t dry mass excludes cargo and propellant. The 300 km and electrodynamic cases reproduce the mass profiles from the three-cycle study. Astra-220 changes length, taper, spin, hub speed and allocation of mass. It has no recovery schedule.

The planar solver uses equatorial J2 gravity, free endpoints, axial tension only and no drag. It divides each arm into 20 cells and refines each into eight links. Shape-preserving cubic interpolation redistributes structural fibre between links and preserves its mass. Nonstructural mass adds inertia. The start is straight and preloaded for the instantaneous unloaded rotation. The velocity-Verlet step uses lagged axial damping, 5 ms steps, a 226.8 GPa effective modulus and 0.01 s damping. These are assumptions. At the first upward crossing of the target the solver interpolates the event time, then detaches at the step end.

The load ratio is the maximum over links of tension divided by local structural linear density and 1,466,500 J/kg. That allowance assumes 75% retention and a safety factor of two on [Toray T1100G strand values](https://www.toraycma.com/wp-content/uploads/T1100G-Technical-Data-Sheet.pdf). It needs verification on a complete joined line. A negative event time means no event in the run.

* Astra-220 peaks at 0.920 and releases at 375.23 s. The optional coast checks tension through the next centroid perigee. Separate undamped and empty-tank starts go slack around 419 and 439 s.
* Electric 300 peaks at 1.363 and releases at 658.01 s. Its first slack link appears at 717.935 s. The raw CSV retains subsequent diagnostic values. The public chart cuts off the series at the last whole second before slack. Later shapes and contact are unresolved.
* The 150 A geometry peaks at 1.749 and loses tension around 72 s. Its later motion is outside the interpretation of this test.

## Three rigid cycles

The independent hub-coordinate implementation uses the same physical assumptions and input schedules as the campaign. It uses a fifth-order Dormand–Prince step, 0.5 s during a loaded swing and 1 s for recovery. In a SciPy solve_ivp port use max_step=5 s or smaller for a rigid swing, an ascending energy event and a refinement check. Resolving the elastic waves requires much smaller steps.

The command schedules are the starting controls. The solver adjusts four parameters in the last block of each recovery by offline finite-difference shooting. It checks radius and speed error at each subsequent pickup, carries state forward, and runs a fourth swing. Expect averages of 7.642 days and 3.072 t per lift for the 6 MW electric case, or 17.388 days and 0.521 t for the 150 A case. Both place cargo at the actual tip. Ideal control, torque cost, power, and fuel delivery still need hardware verification. No independent approach trajectory, combined flexible recovery, flight qualification or Mars delivery follows from these runs.
