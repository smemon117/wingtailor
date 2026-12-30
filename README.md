# WingTailor

**An aerofoil shaped for your mission and your wing.** Live: https://smemon117.github.io/wingtailor/

Enter the mission, weight, speed, stall limit and wing size. WingTailor flies 118 existing aerofoils on that wing, ranks them, then reshapes the best ones to suit. Download the result as a `.dat` file for XFOIL, XFLR5 or CAD. It runs in the browser, with nothing to install.

It covers the wing only. For a whole aircraft, see [MissionFoil Studio](https://github.com/smemon117/missionfoil-studio).

## Method

1. **Needs become targets.** Each mission weighs wing drag at several speeds and load factors. Cargo and general use also reward maximum lift. Stall speed, thickness and pitching moment are limits.
2. **The wing.** A lifting line (Glauert series) gives the load along the span and the induced drag. Profile drag is summed at four sections, each at its own lift and Reynolds number. The wing stalls where a section first reaches its maximum lift.
3. **The sections.** [NeuralFoil](https://github.com/peterdsharpe/NeuralFoil) by Peter Sharpe, a neural network trained on XFOIL, runs in JavaScript.
4. **The search.** BFGS on 17 Kulfan shape numbers, from the three best starting sections. The `medium` network steers, and the `large` one judges each step and picks the winner. This guards against shapes that only exploit an error of one network.

## On screen

Describe the aircraft in a sentence. The air in the main view is an ideal-flow panel solution (`flow.js`), solved again for each shape. It is a picture and does not feed the results. During a search, three starting points race while the leader morphs in the air. Afterwards you can scrub through every better shape. Black is the existing section, orange is the tailored one, blue is air.

## Checks

| Check | Result |
|---|---|
| JavaScript engine against NeuralFoil 0.4.10 in Python, 150 random cases | Largest difference 0.0008 in CL, 0.13 % in CD |
| Engine against MissionFoil's XFOIL library, 3,588 points from -2 to 8 degrees | Median difference 0.016 in CL, 1.5 % in CD |
| Induced drag against the elliptic ideal, taper 0.4 | 1.4 % above it, as theory expects |
| Lift of the ideal-flow picture, NACA 0012 at 6 degrees | Within 2 % of theory |
| Tailored shapes against NeuralFoil `xlarge`, which the search never uses | Section drag changes agree, mostly within about 1 percentage point |

```
node tests/check.mjs                              # engine
node tests/missions.mjs cargo > cargo.txt         # ranking and search for one mission
python tests/independent.py cargo.txt             # the result by the network that the search never uses
```

## Limits

- Results are predictions of XFOIL, not measurements. Stall is the least certain part. Check the final shape in XFOIL or XFLR5 before you build.
- With the starting values, gains over the best existing section are small, about 1 to 5 %. Gains under 2 % are about the size of the engine's own error, and the app says so.
- Straight or tapered wings with an aspect ratio of about 5 or more. No sweep, fuselage, tail, propeller or battery.
- All sections share one lift slope (5.9 per radian) in the lifting line, so induced drag does not depend on the aerofoil.

## Run it

`python -m http.server` in this folder, then open http://localhost:8000. There is no build step. `tools/export.py` rebuilds `data/` after a NeuralFoil update.

## Credits

WingTailor by S M Emon Rashid. `engine/neuralfoil.js`, the networks in `data/` and the shape limits in `engine/shape.js` come from NeuralFoil (MIT licence, see `engine/NEURALFOIL-LICENSE.txt`). Aerofoil coordinates come from the UIUC database through AeroSandbox.
