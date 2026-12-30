"""Check tailored shapes with NeuralFoil's largest network, which the search never uses.

    node tests/missions.mjs surveillance > out.txt; python tests/independent.py out.txt ...

Compares the section drag of each tailored shape with that of the best existing section, at four lift
coefficients around cruise and at the wing's mean Reynolds number."""
import json, re, sys
from pathlib import Path
import numpy as np
import neuralfoil as nf

lib = {s["name"]: s["k"] for s in json.loads((Path(__file__).parent.parent / "data/sections.json").read_text())}
CRUISE = {"surveillance": (0.49, 206e3), "mapping": (0.43, 235e3), "cargo": (0.46, 345e3), "racing": (0.18, 295e3), "general": (0.47, 212e3)}

def polar(k, Re, size):
    a = np.arange(-6, 19, 0.25)
    p = dict(upper_weights=np.array(k[:8]), lower_weights=np.array(k[8:16]), leading_edge_weight=k[16], TE_thickness=max(k[17], 0.0028))
    r = nf.get_aero_from_kulfan_parameters(p, alpha=a, Re=Re, n_crit=6, model_size=size)
    return r["CL"], r["CD"]

def drag(k, cls, Re, size):
    cl, cd = polar(k, Re, size); top = int(np.argmax(cl))
    return np.interp(cls, cl[:top + 1], cd[:top + 1]), cl[top]

for path in sys.argv[1:]:
    text = Path(path).read_text(); mission = re.search(r"(\w+): \d+ of", text)[1]
    base = re.search(r"^  (.{20}) score", text, re.M)[1].strip(); CL, Re = CRUISE[mission]
    runs = re.findall(r"from (.{15,20}?) score (\S+).*\n.*k = (.*)", text)
    name, _, k = min(runs, key=lambda r: float(r[1])); k = [float(v) for v in k.split(",")]
    cls = CL * np.array([0.75, 1, 1.3])
    for size in ("large", "xlarge"):
        (d0, m0), (d1, m1) = drag(lib[base], cls, Re, size), drag(k, cls, Re, size)
        print(f"{mission:13} {size:7} vs {base}: section drag at 0.75, 1, 1.3 x cruise lift {' '.join(f'{100*(b/a-1):+.1f}%' for a, b in zip(d0, d1))}, max lift {100*(m1/m0-1):+.1f}%")
