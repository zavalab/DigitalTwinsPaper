# Digital Twins for Chemical Engineering Research, Education, and Outreach

This repository contains the case studies that accompany the paper:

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

This repository provides two case studies from the paper, each a complete, self-contained digital twin.

## Website

The twins can be opened directly in a browser from <https://zavalab.github.io/DigitalTwins/>, the page that lists the digital twins published by the group.

The paper also describes a collection of fourteen twins for education and outreach, ChemE Digital Twins, which is available at <https://vzavala.github.io/CBEResources/CaseStudies/cbe-digital-twins/>.

## Repository structure

```
├── Distillation Column/            Digital twin of an ethanol–water distillation column with estimation and control
│   ├── Distillation_Column_Digital_Twin.html
│   └── README.md
└── Tennessee Eastman Process/      Digital twin of the Tennessee Eastman plant-wide control problem
    ├── Tennessee_Eastman_Digital_Twin.html
    └── README.md
```

## Case Studies

Each twin is a single HTML file. Open it in a modern desktop browser (Chrome, Edge, Firefox, or Safari); there is nothing to install and no server is needed. Each folder has its own README with a user guide, the model, and the verification of the twin.

### Distillation Column

A digital twin of a multi-tray column that separates ethanol and water, of the kind operated in the unit operations laboratory at the University of Wisconsin–Madison. The twin lets the user look inside the column and observe the composition on every tray, including the trays on which nothing is measured.

- **Physics:** a dynamic tray-by-tray model of the column. The version in this repository uses a default configuration and is not calibrated with laboratory data; the calibration is described in the paper.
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
