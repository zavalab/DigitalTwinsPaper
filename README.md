# Digital Twins for Chemical Engineering Research, Education, and Outreach

This repository contains the case studies and code that accompany the paper:

> V. M. Zavala, A. Mukherjee, and J. C. Flory. *Digital Twins for Chemical Engineering Research, Education, and Outreach.* (2026). [Link to the paper: to be added]

## Overview

We present a perspective on what digital twins are and how they can serve chemical engineering research, education, and outreach. We view a digital twin as a virtual replica of a physical system that provides an immersive experience of its behavior, as a flight simulator does for an aircraft, and that can be used off-line or connected to on-line data. A twin integrates five interconnected elements:

| Element | Role in a twin |
|---|---|
| **Physics** | A physical model that computes the state of the system |
| **Data** | Measurements from sensors (with noise, sampling, delays, and failures) and external data sets |
| **Inference** | Estimates of what cannot be measured (internal states, parameters, health), with their uncertainty |
| **Decisions** | Control, optimization, and design actions computed from the estimates |
| **Visualization** | A realistic, interactive 3D rendering driven by the physical model and the data |

We argue that visualization and inference are the central elements: visualization gives the user *augmented vision* of the system, and inference extends that vision to variables that cannot be observed. We also show how large language models make twins easier to create, and why verification through engineering judgment and data remains essential for realism and consistency.

This repository provides two case studies from the paper, each a complete, self-contained digital twin, and the code used to analyze the structure of the paper.

## Repository structure

```
├── Case Studies/
│   ├── Distillation Column/            Digital twin of the ethanol–water column of the UW–Madison unit operations laboratory
│   └── Tennessee Eastman Process/      Digital twin of the Tennessee Eastman plant-wide control problem
│       ├── Tennessee_Eastman_Digital_Twin.html
│       └── README.md
└── Code/
    ├── build_network.py                Builds the network skeleton of the paper
    ├── template.html                   Interactive viewer template for the network
    ├── network_data.json               Network data (output of build_network.py)
    └── paper_network.html              Self-contained interactive network of the paper
```

## Case Studies

Each twin is a single HTML file. Open it in a modern desktop browser (Chrome, Edge, Firefox, or Safari); there is nothing to install and no server is needed. Each folder has its own README with a user guide, the model, and the verification of the twin.

### Distillation Column

A digital twin of the multi-tray column of the unit operations laboratory at the University of Wisconsin–Madison, which separates ethanol and water. The twin lets the user look inside the column and observe the composition on every tray, including the trays on which nothing is measured.

- **Physics:** a dynamic tray-by-tray model of the column, calibrated with data from the laboratory column.
- **Data:** sensor readings that travel through a communication network, with its latency and lost packets, to a historian.
- **Inference:** a moving horizon estimator (MHE) that infers the states and parameters of the column from the data that have arrived.
- **Decisions:** a model predictive controller (MPC) that computes the reflux ratio and reboiler duty from the estimates.
- **Visualization:** five views of the same state: standard, X-ray (the trays and the liquid inside), thermal, computer vision, and the inferred tray temperatures colored by their uncertainty.

The twin is off-line: it is not connected to the physical column, and its value does not depend on a real-time connection.

### Tennessee Eastman Process

A digital twin of the Tennessee Eastman (TE) challenge process (Downs & Vogel, 1993), the classic plant-wide control problem: five units, eight components, four reactions, a large gas recycle, and 41 measurements.

- **Physics:** a reduced-order dynamic mechanistic model with about 45 states (component balances, Arrhenius kinetics, vapor–liquid equilibrium, Rachford–Rice flash, Kremser stripping, and energy balances), calibrated against the published base case.
- **Data:** noisy sensors and sampled, delayed analyzers that reach the control system over a network with adjustable latency and packet loss; sensor faults; the 15 standard TE disturbances.
- **Inference:** estimates of catalyst activity, cooling-coil fouling, and product composition (mechanistic, data-driven, and hybrid soft sensors), each with its uncertainty; a 2-hour forecast.
- **Decisions:** eleven PI loops with a cascade, two control structures, and laboratories for step testing, loop tuning, the relative gain array, design, and steady-state optimization.
- **Visualization:** a 3D plant drawn at the modeled vessel volumes, with standard, thermal, and information-flow views, and the twin's estimates placed on the equipment.

The twin documents its own design and verification: numbered equations with live values, the source of every parameter, a comparison with the published base case, and automated checks (mass balances, limiting cases, time-step convergence, and known responses).

## Code

`build_network.py` builds the *network skeleton* of the paper, a multi-scale network (paper → sections → paragraphs → sentences) that shows how the text is organized and how its ideas connect. All links are computed, none are drawn by hand:

- **Order:** consecutive paragraphs and consecutive sentences.
- **Reference:** a paragraph that cites a section.
- **Shared idea:** TF-IDF cosine similarity of the wording (paragraph to paragraph across the paper; sentence to sentence within a paragraph).
- **Thread:** one of the three key messages of the paper, detected by keyword patterns: *visualization and inference are central*, *LLMs make twins easy to create*, and *twins serve research, education, and outreach*.

Each paragraph is also scored by its alignment with the central message (its cosine similarity with the abstract).

To explore the network, open `paper_network.html` in a browser. It is self-contained and already includes the data.

To rebuild the network, place the LaTeX source of the paper (`digitaltwinspaper.tex`) and its compiled `digitaltwinspaper.aux` in the folder above `Code/`, then run:

```bash
cd Code
python build_network.py
```

The script reads the two files without changing them and writes `network_data.json` and `paper_network.html` (the latter from `template.html`). It uses only the Python standard library (Python 3.8 or later).

## Citation

If you use the case studies or the code, please cite the paper:

```bibtex
@article{zavala2026digitaltwins,
  title   = {Digital Twins for Chemical Engineering Research, Education, and Outreach},
  author  = {Zavala, Victor M. and Mukherjee, Angan and Flory, Joseph C.},
  journal = {To be added},
  year    = {2026}
}
```

## Contact

Victor M. Zavala (victor.zavala@wisc.edu)
Department of Chemical and Biological Engineering, University of Wisconsin–Madison
