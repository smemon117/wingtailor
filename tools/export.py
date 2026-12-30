"""Write the files that the app takes from NeuralFoil. Run it again after a NeuralFoil update.

    pip install neuralfoil && python tools/export.py

data/net-medium.json, data/net-large.json   the networks, as 16-bit integers
data/sections.json                          the starting aerofoils, as 18 Kulfan numbers each
tests/reference.json                        random cases with NeuralFoil's own answers, for tests/check.mjs

The encoding is that of NeuralFoil's website/live/live.py (MIT, Peter Sharpe).
"""
import base64, json
from pathlib import Path

import numpy as np
import neuralfoil as nf
from neuralfoil import _core, _spec
from neuralfoil._geometry import fit_kulfan_parameters
from neuralfoil.main import _find_airfoil, _load_model

ROOT = Path(__file__).parent.parent
NACA = json.loads((ROOT / "tests/xfoil-library.json").read_text()).keys()  # MissionFoil's sections
NAMED = {
    "clarky": "Clark Y", "e180": "Eppler 180", "e193": "Eppler 193", "e205": "Eppler 205", "e214": "Eppler 214",
    "e216": "Eppler 216", "e374": "Eppler 374", "e387": "Eppler 387", "e423": "Eppler 423", "e168": "Eppler 168",
    "s1210": "Selig S1210", "s1223": "Selig S1223", "s3021": "Selig S3021", "s4083": "Selig S4083",
    "s5010": "Selig S5010", "s7055": "Selig S7055", "s7075": "Selig S7075", "s8036": "Selig S8036", "s4310": "Selig S4310",
    "sd7003": "SD7003", "sd7032": "SD7032", "sd7037": "SD7037", "sd7062": "SD7062", "sd8020": "SD8020",
    "sg6040": "SG6040", "sg6043": "SG6043", "rg15": "RG15", "mh32": "MH 32", "mh45": "MH 45", "mh60": "MH 60",
    "mh78": "MH 78", "mh114": "MH 114", "ag24": "AG24", "ag35": "AG35", "dae11": "DAE-11", "dae21": "DAE-21",
    "dae31": "DAE-31", "fx63137": "Wortmann FX 63-137", "fx60126": "Wortmann FX 60-126", "la203a": "Liebeck LA203A",
    "goe417a": "Goettingen 417a", "hq3010": "HQ 3.0/10", "usa35b": "USA 35B",
    "naca23012": "NACA 23012", "naca23015": "NACA 23015",
}
KEYS = ("upper_weights", "lower_weights", "leading_edge_weight", "TE_thickness")


def encode(arrays, dtype):
    data = np.concatenate([np.ravel(a) for a in arrays]).astype(dtype)
    return base64.b64encode(data.tobytes()).decode()


def layer(weight, bias):
    scale = np.abs(weight).max(axis=0) / 32767
    return {"weight": encode([np.round(weight / scale)], "<i2"), "scale": encode([scale], "<f4"), "bias": encode([bias], "<f4")}


def write(name, content):
    (ROOT / name).write_text(json.dumps(content, separators=(",", ":")))


def network(size):
    model = _load_model(size)
    spec = {k: v for k, v in vars(_spec).items() if isinstance(v, float)}
    spec |= {k: getattr(_core, k) for k in ("LIMIT_WIDTH", "CROSSING_TOLERANCE", "CROSSING_ONSET", "CROSSING_SCALE")}
    write(f"data/net-{size}.json", {
        "version": nf.__version__, "modelSize": size,
        "layers": [layer(w, b) for w, b in model.layers],
        "mean": encode([model.distribution["mean_inputs_scaled"]], "<f4"),
        "whitener": encode([model.distribution["input_whitener_scaled"]], "<f4"),
        "thetaFloor": model.theta_denominator_floor,
        "inputFlip": [_spec.INPUT_FLIP.indices.tolist(), _spec.INPUT_FLIP.signs.tolist()],
        "outputFlip": [_spec.OUTPUT_FLIP.indices.tolist(), _spec.OUTPUT_FLIP.signs.tolist()],
        "spec": spec | {"CROSSING_X_POINTS": _core.CROSSING_X_POINTS.tolist()},
    })


for size in ("medium", "large"):
    network(size)

sections, fits = [], {}
for name, title in {**{f"naca{n}": f"NACA {n}" for n in NACA}, **NAMED}.items():
    coordinates = np.asarray(_find_airfoil(name).coordinates)
    kulfan, _ = fit_kulfan_parameters(coordinates)
    numbers = np.concatenate([np.ravel(kulfan[k]) for k in KEYS])
    sections.append({"id": name, "name": title, "k": np.round(numbers, 5).tolist()})
    if name in ("naca2412", "e387", "s1223", "sd7037", "mh60", "fx63137"):
        fits[name] = {"xy": np.round(coordinates, 6).tolist(), "k": numbers.tolist()}
write("data/sections.json", sections)

random, n = np.random.default_rng(0), 150
shapes = np.array([s["k"] for s in sections])
k = shapes[random.integers(len(shapes), size=n)] * random.uniform(0.8, 1.2, (n, 18))
c = {
    "alpha": random.uniform(-6, 18, n), "Re": 10 ** random.uniform(4.5, 6.7, n),
    "mach": random.uniform(0, 0.3, n), "n_crit": random.uniform(4, 12, n),
    "xtr_upper": np.where(random.random(n) < 0.5, 1, random.random(n)),
    "xtr_lower": np.where(random.random(n) < 0.5, 1, random.random(n)),
}
answers = {}
for size in ("medium", "large"):
    aero = nf.get_aero_from_kulfan_parameters(
        dict(zip(KEYS, (k.T[:8], k.T[8:16], k.T[16], k.T[17]))), **c, model_size=size)
    answers[size] = {"CL": aero["CL"].tolist(), "CD": aero["CD"].tolist(), "CM": aero["CM"].tolist(), "confidence": aero["analysis_confidence"].tolist()}
write("tests/reference.json", {"k": k.tolist(), "c": {a: b.tolist() for a, b in c.items()}, "answers": answers, "fits": fits})
print(len(sections), "sections")
