# Parametric Pump Piping Model

A browser-based parametric 3D piping model for two parallel horizontal centrifugal pumps (P-101A/B) fed from a storage tank. Change the inputs (pressure class, line sizes, strainer type, suction arrangement, pump type…) and the piping is routed automatically by built-in layout rules.

## Features
- Two pump types: end-suction / top-discharge and top-suction / top-discharge.
- 3D solid and single-line (ISO style) views, material take-off (MTO), and a minimum footprint box with clearance warnings.
- Style gallery (`styles.html`) with top-view previews; pick a style and open it in the 3D model.
- Export the plan view as a drawing-entity file for AutoCAD (`PUMPPIPE.lsp`).
- Dimensions follow ASME B36.10 / B16.9 / B16.5 / B16.10. For drawing and layout only, not for procurement.

## Run
ES modules need http(s); `file://` does not work.

```bash
python3 -m http.server   # then open http://localhost:8000/
```

On Windows, `PumpPiping.bat` starts a local server (and the AutoCAD bridge). The site also works on GitHub Pages.

## Test
```bash
node tools/smoke-test.js   # needs Playwright; prints {"errs":[],"cases":72,"warn":[],...}
```

All parameters, constants and formulas are listed in `design-parameters.md`.
