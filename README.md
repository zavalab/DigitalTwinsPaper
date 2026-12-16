# Digital Twins for Chemical Engineering Research, Education, and Outreach

This repository contains the case studies that accompany the paper:

> V. M. Zavala, A. Mukherjee, and J. C. Flory. *Digital Twins for Chemical Engineering Research, Education, and Outreach.* (2026). [Link to the paper: to be added]

## Overview

We present a perspective on what digital twins are and how they can serve chemical engineering research, education, and outreach. We view a digital twin as a virtual replica of a physical system that provides an immersive experience of its behavior, as a flight simulator does for an aircraft, and that can be used off-line or connected to on-line data. A twin integrates five interconnected elements (data, physics, decisions, visualization, and inference):

| Element | What it is | What it includes |
|---|---|---|
| **Data** | Measurements and external signals that inform the twin | Experimental, literature, and public data; sensors; networks and historians |
| **Physics** | A model that predicts how the system responds | Balances, thermodynamics, kinetics, and transport; surrogate and hybrid models |
| **Decisions** | Actions taken on the system | Design, control, optimization, experiments |
| **Visualization** | A realistic 3D rendering of the system | Views of the equipment, of its interior, and of measured and inferred states |
| **Inference** | Estimation of the unobserved state from observable data | Model calibration, state estimation, forecasting, fault detection, what-if scenarios |

We argue that visualization and inference are the central elements: visualization gives the user *augmented vision* of the system, and inference extends that vision to variables that cannot be observed. We also show how large language models make twins easier to create, and why verification through engineering judgment and data remains essential for realism and consistency.

This repository provides two case studies from the paper, each a complete, self-contained digital twin.

## Website

The twins can be opened directly in a browser from <https://zavalab.github.io/DigitalTwins/>, the page that lists the digital twins published by the group:

- Distillation Column: <https://zavalab.github.io/DigitalTwins/distillation-column/>
- Tennessee Eastman Process: <https://zavalab.github.io/DigitalTwins/tennessee-eastman/>

The paper also describes a collection of twins for education and outreach, ChemE Digital Twins, which is available at <https://zavalab.github.io/DigitalTwins/ChemEDigitalTwins/>.

## Repository structure

```
├── Distillation Column/            Digital twin of an ethanol–water distillation column with estimation and control
│   ├── Distillation_Column_Digital_Twin.html    the twin (single page)
│   ├── README.md                                user guide
│   └── Code/                                    source code and build
├── Tennessee Eastman Process/      Digital twin of the Tennessee Eastman plant-wide control problem
│   ├── Tennessee_Eastman_Digital_Twin.html      the twin (single page)
│   ├── USER_GUIDE.md                            user guide
│   ├── README.md                                source code overview
│   └── Code/                                    source code and build
├── Supplementary Material/         Supplementary material of the paper
│   ├── Design_Protocol.pdf                      design protocol given to the LLM, illustrated with the distillation twin
│   └── Audit_of_Data_Models_Software.pdf        audit of the data, models, and software of the two twins
└── Paper Skeleton/                 Network graphic of the structure of the paper
    └── Paper_Skeleton.pdf
```

## Supplementary material

The folder `Supplementary Material` contains the two supplementary documents of the paper:

- **Design protocol:** the requirements that we give to the LLM at the start of a new twin, illustrated with the distillation twin, with the status of each requirement in that twin.
- **Audit of data, models, and software:** for the distillation and Tennessee Eastman twins, the source of the data, the models and how each was verified, and the software.

## Paper skeleton

The folder `Paper Skeleton` contains a graphic of the structure of the paper as a network: a spine (the order of the sections), bones (sections), circles (paragraphs), dots (sentences), and curves (paragraphs connected by shared wording or by a cross-reference). Colors mark the key message that each paragraph carries.

## Case Studies

Each twin is a single HTML file. Open it in a modern desktop browser (Chrome, Edge, Firefox, or Safari); there is nothing to install and no server is needed. Each folder has a user guide with the model and the verification of the twin, and a `Code` folder with the source from which the page is built. Each twin has a Case studies page that answers questions by running the model, provides a labelled data set for testing fault-detection algorithms, and exports the model as Jupyter notebooks in Pyomo and JuMP.

### Distillation Column

A digital twin of a multi-tray column that separates ethanol and water, of the kind operated in the unit operations laboratory at the University of Wisconsin–Madison. The twin lets the user look inside the column and observe the composition on every tray, including the trays on which nothing is measured.

- **Data:** sensor readings that travel through a communication network, with its latency and lost packets, to a historian.
- **Physics:** a dynamic tray-by-tray model of the column. The version in this repository uses a default configuration and is not calibrated with laboratory data; the calibration is described in the paper.
- **Decisions:** a model predictive controller (MPC) that computes the reflux ratio and reboiler duty from the estimates.
- **Visualization:** five views of the same state: standard, X-ray (the trays and the liquid inside), thermal, computer vision, and the inferred tray temperatures colored by their uncertainty.
- **Inference:** a moving horizon estimator (MHE) that infers the states and parameters of the column from the data that have arrived.

The twin is off-line: it is not connected to the physical column, and its value does not depend on a real-time connection.

Developed by Victor M. Zavala.

### Tennessee Eastman Process

A digital twin of the Tennessee Eastman (TE) challenge process (Downs & Vogel, 1993), the classic plant-wide control problem: five units, eight components, four reactions, a large gas recycle, and 41 measurements.

- **Data:** noisy sensors and sampled, delayed analyzers that reach the control system over a network with adjustable latency and packet loss; sensor faults; the 15 standard TE disturbances.
- **Physics:** a reduced-order dynamic mechanistic model with about 45 states (component balances, Arrhenius kinetics, vapor–liquid equilibrium, Rachford–Rice flash, Kremser stripping, and energy balances), calibrated against the published base case.
- **Decisions:** eleven PI loops with a cascade, two control structures, and laboratories for step testing, loop tuning, the relative gain array, design, and steady-state optimization.
- **Visualization:** a 3D plant drawn at the modeled vessel volumes, with standard, thermal, and information-flow views, and the twin's estimates placed on the equipment.
- **Inference:** estimates of catalyst activity, cooling-coil fouling, and product composition (mechanistic, data-driven, and hybrid soft sensors), each with its uncertainty; a 2-hour forecast.

The twin documents its own design and verification: numbered equations with live values, the source of every parameter, a comparison with the published base case, and automated checks (mass balances, limiting cases, time-step convergence, and known responses).

Developed by Angan Mukherjee.

## Authors and citation

Victor M. Zavala, Angan Mukherjee, and Joseph C. Flory, Department of Chemical and Biological Engineering, University of Wisconsin–Madison.

The distillation column twin was developed by Victor M. Zavala and the Tennessee Eastman twin by Angan Mukherjee. If you use the twins in a course, a talk or a publication, please cite the paper:

> V. M. Zavala, A. Mukherjee, and J. C. Flory. *Digital Twins for Chemical Engineering Research, Education, and Outreach.* (2026).
