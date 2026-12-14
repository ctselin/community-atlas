# Architecture

CesiumJS provides the geographic camera, globe, 2D projection, pickable building entities, and optional glTF rendering. The application is native JavaScript and HTML/CSS with no UI framework or runtime map service. The browser loads all required assets from the deployment origin.

| Path | Responsibility |
| --- | --- |
| `src/main.js` | Viewer, camera, vector layers, inspector, and layout coordination |
| `src/terrain.js` | Georeferenced terrain, relief shading, water mask, contours, and draping |
| `src/buildings.js` | Independently pickable extrusions, local edits, and lazy model substitution |
| `src/measurements.js` | Measurements and visual feedback |
| `src/geography.js` | Shared metric conversions, local plan geometry, and DEM interpolation |
| `public/communities/<slug>/` | Configuration, builds of source data, terrain, and optional local models |
| `scripts/` | Discovery, acquisition, conversion, validation, build, and browser verification |

Cesium positions are based on the WGS 84 ellipsoid. The elevation grid stores NAVD 88 orthometric heights. The renderer adds a constant NOAA GEOID12B separation at the model focus as a local approximation. Readouts and exports preserve NAVD 88. The terrain is a compact mesh generated at startup from a 16-bit little-endian decimetre grid. The grid file contains north-to-south rows and west-to-east columns, sampled at pixel centres. Display heights have a scale of 1. Terrain outside the committed bounds uses Cesium's flat ellipsoid without DEM readouts.

The basemap combines OSM water polygons and airport geometry with shaded relief. A shoreline mask drawn from the source polygons gives the water a finer graphic edge than the elevation grid. Roads sample the grid at intervals of at most 10 m before drawing. OSM polygons are clipped against the model bounds. Display contours follow the rendered triangles and are masked over mapped water. Point elevations use the grid's bilinear interpolation. The 3D camera keeps a fixed local heading and pitch while panning and zooming. Measurements use geodesic or local metric coordinates independent of screen projection. The scale indicator approximates scale at the lower centre of the viewport.

The viewer adds an estimated gable to each footprint in 3D. Its ridge follows the longest exterior edge, and both slopes are clipped to the footprint, including courtyard openings. A building's reference elevation comes from the arithmetic mean of exterior vertices. Its extrusion extends below the lowest sampled edge vertex to help ground it. The displayed height runs from the reference elevation to the modeled ridge. Terrain and building geometry can be refreshed independently.

## Start another community

1. Choose a slug, unique Building ID prefix, townsite focus, and a search rectangle broad enough to include nearby development. Copy Tanana's configuration schema.
2. Define buffer distances in metres for west, south, east, and north. Use the road network and local geography to decide which terrain and waterfront should be visible. Run `npm run bounds -- <slug>` to fit mapped building and aerodrome polygons with those margins and round outward. If the proposed boundary exceeds the discovery bounds, expand the discovery scan.
3. Check the suitable DEM coverage, catalog item, publication date, vertical datum, and redistribution terms. Pick raster dimensions to match the desired output spacing. Set a documented local scene offset if needed. Specify public OSM water relation IDs when the bounded extract cuts a relation.
4. Run `npm run acquire -- <slug>`, `npm run generate -- <slug>`, and `npm test`. Use `npm run acquire -- <slug> --without-terrain` if suitable source elevations are unavailable. The viewer labels that fallback as temporary flat terrain.
5. Build and open `?community=<slug>` under the project root. Visually check boundaries, buildings, terrain, and attribution. Commit only derived public data and provenance.

## Deploy

GitHub Pages uses GitHub Actions as its source. Push to `main` or invoke the deployment workflow. The workflow installs dependencies, validates all community bundles, builds `dist/`, and uploads and deploys a Pages artifact. The HTML points to a release directory keyed by the application and data content so a refreshed page loads the matching modules and dataset together. The original asset URLs remain available for existing links. Browser verification can target the published URL and reports first-load resource transfer based on browser performance entries.

## Fixed architectural view

The townsite uses an orthographic camera with a 46° downward angle. The configured distanceM controls horizontal span in metres. Click to center a building, scroll or pinch to zoom and drag to pan. Camera rotation stays disabled. Road widths are symbolic by class, scaled with zoom and clamped for legibility. They are unsuitable for right-of-way measurements.

The model uses shader grain, three shared procedural tree images and a town-centred shadow mask with separate building and tree channels. Shadows approximate studio lighting, independent of local time and sun angle. Buildings outside the mask still use their original geometry. The shadow mask and tree symbols are display aids and do not change the DEM or exported building data. The new clinic retains its documented red roof accent. The generated concept artwork is not shipped.

## Pan performance

The DEM is rendered in patches of at most 96 × 72 cells, with shared edge samples and unchanged triangulation. Tree batches use 384 m cells. Cesium can reject offscreen groups. The local DEM replaces globe rendering. Single-sample drawing reduces edge smoothing and fill cost. Slower streams of pointer or wheel events temporarily use a 0.68 render scale. The prior scale returns on release or after 220 ms of wheel inactivity.

After building, run `node scripts/benchmark.mjs` with the same CHROMIUM_PATH as the smoke test. This runs a synthetic out-and-back drag on the townsite at 1440 × 900 in headless Chromium with SwiftShader. Results are mean animation frame intervals for the final 20 steps. The two full-scene passes bracket tests with one layer hidden at a time. These timings compare builds under software rendering and do not predict GPU frame rates.

## Building records demo

The two public sample SVG sheets describe a fictional workshop. Every selected building opens the same samples and example task list. The context label is derived from the selected ID, with no private request or write. Keep real files, identities, jobs and notes out of the client and public deployment. A future private service should authorize access to each building and record before returning data.

The map orientation stays fixed. Near-screen models load below 450 m viewport width and unload at 550 m or outside a buffered viewport. Selection is independent. src/preview.js creates a second on-demand Cesium viewer on first selection and reuses it for isolated orbit, zoom and expanded viewing. It uses the same ID, massing and GLB as the atlas with a level base. Estimated colors can be disabled for neutral massing. The hover label uses a delayed pick that is cancelled on drag. Selection is a projected screen frame independent of the building materials.
