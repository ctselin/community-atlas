# Community Atlas

[Tanana, Alaska live viewer](https://ctselin.github.io/community-atlas/)

Community Atlas is a browser-based existing-conditions model of Tanana. It covers the townsite, nearby mapped buildings, roads, Ralph M. Calhoun Memorial Airport, the Yukon River waterfront, and the surrounding terrain. The prototype uses CesiumJS and static assets on GitHub Pages.

- Select a footprint or search for an exact Building ID or known name to inspect the record.
- Drag to pan and scroll or pinch to zoom with a fixed orthographic 3D view. Home opens the townsite view, and the full-extent button shows the airport and surrounding terrain.
- Open **Layers and measurements** in the inspector to toggle map layers and access measurement tools. Contours use a 10 m interval, displayed as approximately 33 ft.
- Measure horizontal distance, shortest footprint separation, approximate plan area, DEM elevation, or modeled building height.
- Edit height, roof metadata, name, or notes and export the building data as JSON. Edits stay in the current browser until exported. The warm white gables are estimated procedural forms.

Use the viewer for community-scale exploration. For verified dimensions, elevations, or site planning, use a professional survey and locally verified building information.

[Tanana Health Center](docs/screenshots/clinic.png) · [Townsite view](docs/screenshots/overview.png) · [Building selection](docs/screenshots/building.png) · [Community extent with contours](docs/screenshots/plan.png)

## Run locally

Use Node.js 24 or later.

```sh
npm ci
npm test
npm run build
npm run serve
```

Open [the local viewer](http://127.0.0.1:8080/community-atlas/). To run the WebGL browser checks and capture screenshots, install Chromium with `npx playwright install chromium` and run `npm run verify:browser`. Set `CHROMIUM_PATH` to use an existing supported Chromium executable. Pass a production URL to run the same browser checks against it. The browser test starts its own local server when no URL is supplied.

## Rebuild the model

```sh
npm run bounds -- tanana
npm run acquire -- tanana
npm run generate -- tanana
npm test
npm run build
```

The first command proposes bounds from mapped development. Reflect approved bounds in the community configuration before acquiring data. Downloads are stored under ignored `raw/<community>/`. Generated deployment data live in `public/communities/<community>/`. The GitHub Action builds from committed derived assets, so production deploys work even while a GIS service is offline.

- [Data coverage, attribution, and accuracy](docs/data_sources.md)
- [Architecture and community setup](docs/architecture.md)
- [Building model and refinement standards](docs/model_standards.md)
- [Recommended model improvements](docs/roadmap.md)
- [Persistent development instructions](AGENTS.md)

## Try the building archive demo

[Rotate the clinic model](https://ctselin.github.io/community-atlas/?building=TN-0001&view=model) · [Sample drawings](https://ctselin.github.io/community-atlas/?building=TN-0001&demo=drawings) · [Sample facilities log](https://ctselin.github.io/community-atlas/?building=TN-0001&demo=facilities)

Hover over a building for its name or ID. Click to open its inspector. All demo files and maintenance examples are fictional and shared across the demonstration. No confidential records are stored. Use Layers and measurements to switch off estimated colors. See the data sources for the separate roof estimation and clinic model generation steps.

Select a building and drag its preview to orbit. Expand for a larger view. Use the wheel, pinch or +/− to zoom. Map orientation stays fixed. See [model handoff](docs/model_standards.md#architect-handoff) for future IFC-derived replacements.
