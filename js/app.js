'use strict';

/**
 * FlyBy – main application
 *
 * Responsibilities:
 *   • File loading (drag-drop + input)
 *   • Track management (add / remove / toggle visibility)
 *   • Leaflet map rendering
 *   • Chart.js chart rendering (altitude, speeds, glide)
 *   • Hover sync: hovering the chart highlights the matching position on the map
 */

// ── State ────────────────────────────────────────────────────────────────────

/** @type {Array<object>} loaded track objects (from parser.js) */
let tracks = [];

/** @type {L.Map|null} */
let map = null;

/** @type {import('chart.js').Chart|null} */
let chart = null;

/** @type {string} currently active chart metric key */
let activeMetric = 'altitude';

// ── Chart metric definitions ─────────────────────────────────────────────────

const METRICS = {
  altitude: {
    yLabel:   'Altitude MSL (m)',
    getValue: p => p.alt,
  },
  hspeed: {
    yLabel:   'Horizontal Speed (m/s)',
    getValue: p => p.hSpeed,
  },
  vspeed: {
    yLabel:   'Vertical Speed – down (m/s)',
    getValue: p => p.velD,
  },
  glide: {
    yLabel:   'Glide Ratio',
    getValue: p => p.glide,   // null when not gliding
  },
};

// ── Boot ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  initMap();
  initChart();
  initFileHandling();
  initChartTabs();
});

// ── Map ───────────────────────────────────────────────────────────────────────

function initMap() {
  map = L.map('map', { zoomControl: true });

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://openstreetmap.org">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }).addTo(map);

  map.setView([20, 0], 2);
}

// ── Chart ─────────────────────────────────────────────────────────────────────

function initChart() {
  const ctx = document.getElementById('main-chart').getContext('2d');

  chart = new Chart(ctx, {
    type: 'line',
    data: { datasets: [] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      parsing: false, // data already in {x,y} form
      interaction: {
        mode: 'index',
        intersect: false,
        axis: 'x',
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: items => `t = ${Number(items[0].parsed.x).toFixed(1)} s`,
            label: item  => `${item.dataset.label}: ${_fmtChartVal(item.parsed.y)}`,
          },
        },
      },
      scales: {
        x: {
          type: 'linear',
          title: { display: true, text: 'Elapsed Time (s)', color: '#8b949e' },
          grid:  { color: '#21262d' },
          ticks: { color: '#8b949e', maxTicksLimit: 12 },
        },
        y: {
          title: { display: true, text: METRICS[activeMetric].yLabel, color: '#8b949e' },
          grid:  { color: '#21262d' },
          ticks: { color: '#8b949e' },
        },
      },
      // Sync chart hover → map markers
      onHover: (evt, _elements, ch) => {
        if (!evt || !evt.native) return;
        const xScale = ch.scales.x;
        if (!xScale) return;
        const elapsedAtCursor = xScale.getValueForPixel(evt.x);
        if (elapsedAtCursor == null) return;
        _syncMapMarkers(elapsedAtCursor);
      },
    },
  });

  // Hide markers when mouse leaves the chart canvas
  document.getElementById('main-chart').addEventListener('mouseleave', () => {
    tracks.forEach(t => {
      if (t.hoverMarker) t.hoverMarker.setStyle({ opacity: 0, fillOpacity: 0 });
    });
  });
}

function _fmtChartVal(v) {
  if (v == null) return '—';
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

// ── File handling ─────────────────────────────────────────────────────────────

function initFileHandling() {
  const dropZone = document.getElementById('drop-zone');

  // Drag-over on the initial drop zone
  dropZone.addEventListener('dragover', e => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', e => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    _loadFileList(e.dataTransfer.files);
  });

  // Drag-drop anywhere when the app is showing (tracks loaded)
  document.body.addEventListener('dragover', e => {
    if (tracks.length) e.preventDefault();
  });
  document.body.addEventListener('drop', e => {
    if (tracks.length) { e.preventDefault(); _loadFileList(e.dataTransfer.files); }
  });

  // File inputs
  ['file-input-main', 'file-input-header'].forEach(id => {
    document.getElementById(id).addEventListener('change', e => {
      _loadFileList(e.target.files);
      e.target.value = '';
    });
  });
}

async function _loadFileList(fileList) {
  const files = Array.from(fileList).filter(f => /\.(csv|flys|txt)$/i.test(f.name));

  if (!files.length) {
    _showError('No compatible files found. Please provide FlySight CSV files (.csv).');
    return;
  }

  for (const file of files) {
    // Avoid loading the same file twice (by name comparison)
    if (tracks.some(t => t.filename === file.name)) {
      _showError(`"${file.name}" is already loaded.`);
      continue;
    }
    try {
      const text  = await file.text();
      const track = parseFlySightFile(text, file.name);
      _addTrack(track);
    } catch (err) {
      _showError(`Failed to load ${file.name}: ${err.message}`);
    }
  }
}

// ── Track management ──────────────────────────────────────────────────────────

function _addTrack(track) {
  tracks.push(track);
  _buildMapLayers(track);

  // Fit map to all visible tracks
  _fitMapToTracks();

  _showApp();
  _renderTrackList();
  _updateChart();
}

function _buildMapLayers(track) {
  const latlngs = track.points.map(p => [p.lat, p.lon]);

  track.mapLine = L.polyline(latlngs, {
    color:   track.color,
    weight:  2.5,
    opacity: 0.85,
  }).addTo(map);

  // Start marker (hollow circle)
  track.startMarker = L.circleMarker(latlngs[0], {
    radius:      5,
    color:       track.color,
    fillColor:   '#fff',
    fillOpacity: 1,
    weight:      2,
  }).bindTooltip(`Start: ${track.name}`, { sticky: false }).addTo(map);

  // End marker (filled circle)
  track.endMarker = L.circleMarker(latlngs[latlngs.length - 1], {
    radius:      5,
    color:       track.color,
    fillColor:   track.color,
    fillOpacity: 1,
    weight:      2,
  }).bindTooltip(`End: ${track.name}`, { sticky: false }).addTo(map);

  // Hover crosshair (hidden by default)
  track.hoverMarker = L.circleMarker([0, 0], {
    radius:      7,
    color:       '#fff',
    fillColor:   track.color,
    fillOpacity: 0,
    opacity:     0,
    weight:      2,
  }).addTo(map);
}

function _removeTrack(id) {
  const idx = tracks.findIndex(t => t.id === id);
  if (idx < 0) return;

  const track = tracks[idx];
  [track.mapLine, track.startMarker, track.endMarker, track.hoverMarker].forEach(layer => {
    if (layer) map.removeLayer(layer);
  });

  tracks.splice(idx, 1);

  if (!tracks.length) _showDropZone();
  _renderTrackList();
  _updateChart();
}

function _toggleTrackVisibility(id) {
  const track = tracks.find(t => t.id === id);
  if (!track) return;

  track.visible = !track.visible;

  const layers = [track.mapLine, track.startMarker, track.endMarker];
  if (track.visible) {
    layers.forEach(l => l && l.addTo(map));
  } else {
    layers.forEach(l => l && map.removeLayer(l));
    if (track.hoverMarker) {
      track.hoverMarker.setStyle({ opacity: 0, fillOpacity: 0 });
    }
  }

  _renderTrackList();
  _updateChart();
}

function _fitMapToTracks() {
  const lines = tracks.filter(t => t.visible && t.mapLine).map(t => t.mapLine);
  if (!lines.length) return;
  const group = L.featureGroup(lines);
  map.fitBounds(group.getBounds().pad(0.08));
}

// ── Map hover sync ────────────────────────────────────────────────────────────

/**
 * Move hover markers to the position matching `elapsedTime` on each track.
 * Uses binary search for efficiency.
 */
function _syncMapMarkers(elapsedTime) {
  tracks.forEach(track => {
    if (!track.visible || !track.hoverMarker) return;

    const pts = track.points;
    let lo = 0, hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].elapsed < elapsedTime) lo = mid + 1;
      else hi = mid;
    }

    const pt = pts[lo];
    if (!pt) return;

    track.hoverMarker.setLatLng([pt.lat, pt.lon]);
    track.hoverMarker.setStyle({ opacity: 1, fillOpacity: 1 });
  });
}

// ── Chart ─────────────────────────────────────────────────────────────────────

function initChartTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      activeMetric = btn.dataset.chart;
      _updateChart();
    });
  });
}

function _updateChart() {
  if (!chart) return;

  const metric = METRICS[activeMetric];

  chart.data.datasets = tracks
    .filter(t => t.visible)
    .map(t => {
      const data = t.points
        .map(p => ({ x: p.elapsed, y: metric.getValue(p) }))
        .filter(d => d.y !== null && !isNaN(d.y));

      return {
        label:           t.name,
        data,
        borderColor:     t.color,
        backgroundColor: _hexAlpha(t.color, 0.08),
        borderWidth:     1.5,
        pointRadius:     0,
        pointHoverRadius: 3,
        tension:         0.2,
        fill:            false,
        spanGaps:        false,
      };
    });

  chart.options.scales.y.title.text = metric.yLabel;
  chart.update('none');
}

// ── UI visibility helpers ─────────────────────────────────────────────────────

function _showApp() {
  document.getElementById('drop-zone').classList.remove('active');
  document.getElementById('app-main').classList.remove('hidden');
  document.getElementById('charts-section').classList.remove('hidden');
  document.body.classList.add('has-tracks');

  // Invalidate map size in case it was rendered while hidden
  setTimeout(() => map && map.invalidateSize(), 50);
}

function _showDropZone() {
  document.getElementById('drop-zone').classList.add('active');
  document.getElementById('app-main').classList.add('hidden');
  document.getElementById('charts-section').classList.add('hidden');
  document.body.classList.remove('has-tracks');
}

// ── Track list rendering ──────────────────────────────────────────────────────

function _renderTrackList() {
  const container = document.getElementById('track-list');
  container.innerHTML = tracks.map(_trackCardHTML).join('');

  // Attach event listeners
  container.querySelectorAll('[data-action="remove"]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      _removeTrack(btn.dataset.id);
    });
  });

  container.querySelectorAll('[data-action="toggle"]').forEach(cb => {
    cb.addEventListener('change', () => _toggleTrackVisibility(cb.dataset.id));
  });

  container.querySelectorAll('.track-header').forEach(header => {
    header.addEventListener('click', e => {
      // Don't expand when clicking checkbox or remove button
      if (e.target.closest('[data-action]')) return;
      header.closest('.track-card').classList.toggle('expanded');
    });
  });
}

function _trackCardHTML(track) {
  const s = track.stats;

  const fmtDur  = sec => {
    const m = Math.floor(sec / 60), ss = Math.floor(sec % 60);
    return m ? `${m}m ${ss}s` : `${ss}s`;
  };
  const fmtAlt  = m  => `${m.toFixed(0)} m  /  ${(m * 3.28084).toFixed(0)} ft`;
  const fmtSpd  = ms => `${ms.toFixed(1)} m/s  /  ${(ms * 3.6).toFixed(1)} km/h`;
  const fmtDist = m  => m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(0)} m`;

  return `
  <div class="track-card${track.visible ? '' : ' dimmed'}" data-id="${track.id}">
    <div class="track-header">
      <span class="track-color-dot" style="background:${track.color}"></span>
      <span class="track-name" title="${_esc(track.filename)}">${_esc(track.name)}</span>
      <span class="track-expand-icon">▶</span>
      <input  type="checkbox" class="track-toggle" data-action="toggle" data-id="${track.id}"
              ${track.visible ? 'checked' : ''} title="Show/hide track" />
      <button class="track-remove" data-action="remove" data-id="${track.id}"
              title="Remove track" aria-label="Remove track ${_esc(track.name)}">×</button>
    </div>
    <div class="track-stats">
      <div class="stats-section-title">Time &amp; Distance</div>
      <div class="stat-row"><span class="stat-label">Duration</span>    <span class="stat-value">${fmtDur(s.duration)}</span></div>
      <div class="stat-row"><span class="stat-label">Distance</span>    <span class="stat-value">${fmtDist(s.distance)}</span></div>
      <div class="stat-row"><span class="stat-label">Data Points</span> <span class="stat-value">${s.pointCount.toLocaleString()}</span></div>

      <div class="stats-section-title">Altitude</div>
      <div class="stat-row"><span class="stat-label">Max Alt</span>     <span class="stat-value">${fmtAlt(s.maxAlt)}</span></div>
      <div class="stat-row"><span class="stat-label">Min Alt</span>     <span class="stat-value">${fmtAlt(s.minAlt)}</span></div>
      <div class="stat-row"><span class="stat-label">Alt Drop</span>    <span class="stat-value">${fmtAlt(s.altDrop)}</span></div>

      <div class="stats-section-title">Speed</div>
      <div class="stat-row"><span class="stat-label">Max Horiz</span>   <span class="stat-value">${fmtSpd(s.maxHSpeed)}</span></div>
      <div class="stat-row"><span class="stat-label">Max Vert</span>    <span class="stat-value">${fmtSpd(s.maxVSpeed)}</span></div>
      <div class="stat-row"><span class="stat-label">Max 3-D</span>     <span class="stat-value">${fmtSpd(s.maxTotalSpeed)}</span></div>
      ${s.avgGlide !== null
        ? `<div class="stat-row"><span class="stat-label">Avg Glide</span> <span class="stat-value">${s.avgGlide.toFixed(2)} : 1</span></div>`
        : ''}
    </div>
  </div>`.trim();
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function _esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _hexAlpha(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function _showError(msg) {
  const el = document.createElement('div');
  el.className   = 'error-toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 5500);
}
