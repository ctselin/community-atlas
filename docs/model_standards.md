# Model standards

Building identity, footprint, and visualization are separate. `buildings.json` contains metadata, while `buildings.geojson` contains one Polygon or MultiPolygon feature per Building ID. Multipart objects share one logical ID and all of their components highlight together.

Tanana's IDs use `TN-W<OSM way ID>` or `TN-R<OSM relation ID>`. The type namespace avoids collisions. If the source replaces a feature, map its new source key to the existing identifier in `building-id-overrides.json`, for example `{"relation/123": "TN-W456"}`. Check that the superseded key is absent from the active extract before transferring the ID. IDs remain in exported data. The geometry version is a fingerprint of the footprint, derived or refined height, ground sample, and model placement fields. Version model filenames whenever binary contents change.

Metadata includes the anchor coordinates, footprint area, orientation, modeled height, ground reference elevation, known roof form, rendered roof convention, optional model fields, source object URL, collection date when supplied, upstream edit time, model update date, and notes. Orientation is the longest exterior footprint edge as an axial bearing in degrees from true north. It describes the footprint only. An OSM object revision timestamp records a database edit. Acquisition and generation dates describe the Atlas release.

| Status | Meaning |
| --- | --- |
| Estimated | Explicit model assumption, including the displayed gable, or browser-local estimate |
| GIS Derived | Digitized in or computed from geographic source data |
| Documented | Supported by a traceable document |
| Field Verified | Checked on site and documented |
| Survey Verified | Supported by a documented professional survey |
| null | Unknown |

## Refine a building

1. Keep its Building ID. If changing a footprint through the publishing pipeline, reconcile upstream source keys, regenerate the geometry and metadata, and verify the display.
2. For published metadata, add an entry keyed by Building ID in `building-refinements.json`, including the source and updated verification information for any changed fields. The release generator recalculates identity-linked geometry fields. Published footprint corrections should be made to an approved source or carried as reviewed GeoJSON changes with provenance.
3. For a detailed model, put a public, non-sensitive `*.glb` or `*.gltf` in `models/`. Use metre-scale glTF coordinates and place the model origin at the building's anchor and ground plane. Record `model.uri` relative to the community bundle, `headingDegrees` for Cesium's local heading, optional `verticalOffsetM`, and `scale` if needed. Prefer a self-contained GLB. Keep all approved glTF sidecars under `models/` with relative paths.
4. Test orientation, vertical offset, selection, and rendering at close range. The browser fetches a detailed model on selection in 3D and shows the footprint massing while it loads, in the community overview, and in 2D.

Local edits can be exported for review. An exported edit includes the same Building ID, updated metadata, and footprint geometry. Review source evidence and privacy before incorporating an edit into a published bundle.
