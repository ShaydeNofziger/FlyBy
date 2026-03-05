# FlyBy

**FlySight multi-track viewer** — visualise and analyse FlySight GPS tracks directly in your browser, with no installation or server required.

![FlyBy screenshot placeholder](https://placehold.co/900x450/0d1117/58a6ff?text=FlyBy+%E2%80%93+FlySight+Multi-Track+Viewer)

---

## Features

- **Multi-track support** — load several FlySight CSV files at once and compare them side-by-side on a single map and chart
- **Interactive map** — tracks rendered as coloured polylines on an OpenStreetMap base layer; start/end markers for each track
- **Four chart views** — switch between Altitude, Horizontal Speed, Vertical Speed, and Glide Ratio over elapsed time
- **Hover sync** — hovering over the chart moves a crosshair marker on the map to the matching GPS position
- **Per-track statistics** — duration, distance, max/min altitude, max horizontal/vertical/3-D speed, average glide ratio
- **FlySight v1 & v2 CSV** — auto-detected; no manual format selection needed
- **Runs offline** — open `index.html` in any modern browser; dependencies are loaded from CDN on first use

---

## Quick Start

1. Clone or download this repository.
2. Open `index.html` in Chrome, Firefox, Safari, or Edge.
3. Drag and drop one or more FlySight `.csv` files onto the page, or click **Choose Files**.
4. Use the tab bar at the bottom to switch between chart types.
5. Hover over the chart to highlight matching positions on the map.
6. Click a track card in the right panel to expand its detailed statistics.
7. Use the checkbox on a track card to show/hide it; click **×** to remove it entirely.

> **Tip:** You can drag additional files onto the map at any time to add more tracks.

---

## FlySight File Format

FlyBy supports both firmware generations:

### v1 (classic CSV)

```
time,lat,lon,hMSL,velN,velE,velD,hAcc,vAcc,sAcc,heading,cAcc,gpsFix,numSV
,(deg),(deg),(m),(m/s),(m/s),(m/s),(m),(m),(m/s),(deg),(deg),,
2024-06-01T12:00:00.00Z,47.1234,-122.5678,2438.4,0.02,-0.01,42.1,...
```

### v2 (extended metadata)

```
$FLYS,2
$COL,GNSS,$time,$lat,$lon,$hMSL,$velN,$velE,$velD,$hAcc,$vAcc,$sAcc,$gpsFix,$numSV
$UNIT,GNSS,,(deg),(deg),(m),(m/s),(m/s),(m/s),(m),(m),(m/s),,
$DATA
GNSS,2024-06-01T12:00:00.000Z,47.1234,-122.5678,2438.4,0.02,-0.01,42.1,...
```

---

## Computed Metrics

| Metric | Formula |
|---|---|
| Horizontal Speed | `√(velN² + velE²)` |
| 3-D Speed | `√(velN² + velE² + velD²)` |
| Glide Ratio | `hSpeed / velD` (shown only when `velD > 1 m/s`) |
| Distance | Haversine sum of consecutive GPS points |

All speeds are displayed in both **m/s** and **km/h**; altitudes in both **m** and **ft**.

---

## Project Structure

```
FlyBy/
├── index.html       # Single-page application shell
├── css/
│   └── styles.css   # Dark-theme layout (fixed header + map + chart)
└── js/
    ├── parser.js    # FlySight CSV parser (v1 + v2, derived values, stats)
    └── app.js       # Leaflet map, Chart.js chart, file handling, UI
```

No build step is required. External dependencies (Leaflet 1.9.4, Chart.js 4.4.0) are loaded from CDN.

---

## Browser Compatibility

| Browser | Minimum version |
|---|---|
| Chrome / Edge | 90+ |
| Firefox | 88+ |
| Safari | 15+ |

---

## Contributing

1. Fork the repository and create a feature branch.
2. Make your changes (no build step needed — just edit the files).
3. Open a pull request with a clear description of what you changed and why.

---

## License

MIT — see [LICENSE](LICENSE) for details.
