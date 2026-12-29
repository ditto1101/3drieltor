// The map itself: MapLibre with our colours, homes as price tags, borders of districts, one movable point for an owner.
import * as gl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import '../styles/map.css';
import { mapStyle } from './style.js';
import { lang } from '../i18n.js';
import { t, money, calm } from '../ui.js';
import { pointOf } from '../shared/places.js';
import { outlines } from '../shared/borders.js';

gl.setWorkerUrl(worker);
export const COUNTRY = [55.9, 37.1, 73.3, 45.7];

function open(el, options) {
  const map = new gl.Map({
    container: el, style: mapStyle(lang), attributionControl: { compact: true }, maxBounds: [48, 32, 81, 51], maxPitch: 65, minZoom: 3.5, fadeDuration: calm() ? 0 : 200,
    locale: {
      'NavigationControl.ZoomIn': t('Closer'), 'NavigationControl.ZoomOut': t('Farther'), 'NavigationControl.ResetBearing': t('North up'), 'GeolocateControl.FindMyLocation': t('Where I am'), 'GeolocateControl.LocationNotAvailable': t('Your location is not available'), 'AttributionControl.ToggleAttribution': t('About the map'), 'Map.Title': t('Map'),
      'CooperativeGesturesHandler.WindowsHelpText': t('Hold Ctrl and scroll to zoom'), 'CooperativeGesturesHandler.MacHelpText': t('Hold ⌘ and scroll to zoom'), 'CooperativeGesturesHandler.MobileHelpText': t('Move the map with two fingers'),
    },
    ...options,
  });
  map.addControl(new gl.NavigationControl({ visualizePitch: true }), 'top-right');
  const ready = new Promise((ok) => { map.on('style.load', ok); });
  // The tiles never came: no internet, or their server is down.
  let came = false; map.on('data', (e) => { if (e.sourceId === 'osm' && e.sourceDataType === 'metadata') came = true; });
  const lost = new Promise((ok) => { map.on('error', (e) => { if (!came && e.sourceId === 'osm') ok(); }); });
  // District borders lie under the names, so every map can show them.
  ready.then(() => {
    map.addSource('districts', { type: 'geojson', data: outlines([]) });
    map.addLayer({ id: 'districts-fill', type: 'fill', source: 'districts', paint: { 'fill-color': '#8fb0ff', 'fill-opacity': ['case', ['get', 'on'], 0.13, 0] } }, 'street');
    map.addLayer({ id: 'districts-line', type: 'line', source: 'districts', layout: { 'line-join': 'round' }, paint: { 'line-color': '#8fb0ff', 'line-opacity': ['case', ['get', 'on'], 0.95, 0.4], 'line-width': ['case', ['get', 'on'], 2.2, 1.1] } }, 'street');
  });
  /** `on`: keys of the districts to fill; `faint`: also draw all the others thinly. */
  const districts = (on, faint = false) => ready.then(() => { const d = outlines(faint ? undefined : on); for (const x of d.features) x.properties.on = on.includes(x.properties.key); map.getSource('districts')?.setData(d); });
  const size = new ResizeObserver(() => map.resize()); size.observe(el);
  return { map, ready, lost, districts, close: () => { size.disconnect(); map.remove(); } };
}

/** Homes as price tags. Tags that would cover each other become one tag with a number. */
export function homeMap(el, { onPick, onView, bounds = COUNTRY, padding = { top: 64, right: 84, bottom: 56, left: 56 } }) {
  const { map, ready, lost, districts, close } = open(el, { bounds, fitBoundsOptions: { padding, maxZoom: 14 } });
  // Turning the phone or opening a filter changes the size of the map: what was in view stays in view until the visitor moves it.
  let last = [bounds, 14]; map.on('movestart', (e) => { if (e.originalEvent || e.geolocateSource) last = null; }); map.on('resize', () => { if (last) map.fitBounds(last[0], { padding, maxZoom: last[1], animate: false }); });
  map.addControl(new gl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false, showAccuracyCircle: true }), 'top-right');
  let homes = [], picked = null, hot = null, pins = new Map(); // key: ids of the homes in a tag

  function arrange() {
    const groups = [], lone = [];
    for (const h of homes) {
      const at = pointOf(h); if (!at) continue;
      const p = map.project([at.lon, at.lat]), item = { h, at, x: p.x, y: p.y };
      if (h.id === picked) { lone.push({ list: [item], ...item }); continue; }
      const near = groups.find((g) => Math.abs(g.x - p.x) < 66 && Math.abs(g.y - p.y) < 34);
      if (near) near.list.push(item); else groups.push({ list: [item], ...item });
    }
    const next = new Map();
    for (const g of [...groups, ...lone]) {
      const ids = g.list.map((i) => i.h.id), key = ids.join(), one = g.list.length === 1 ? g.list[0].h : null;
      const lat = g.list.reduce((s, i) => s + i.at.lat, 0) / ids.length, lon = g.list.reduce((s, i) => s + i.at.lon, 0) / ids.length;
      let pin = pins.get(key); pins.delete(key);
      if (!pin) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'pin num';
        b.textContent = one ? money(one.price) : t('{n} homes', { n: ids.length }); b.setAttribute('aria-label', one ? `${one.title}, ${money(one.price)}` : b.textContent);
        b.addEventListener('click', (e) => { e.stopPropagation(); if (one) onPick([one.id]); else spread(g.list); });
        const holder = document.createElement('div'); holder.className = 'pin-at'; holder.append(b); // the map moves the holder, so the tag itself is free to grow and shrink
        pin = { b, holder, marker: new gl.Marker({ element: holder, anchor: 'bottom', offset: [0, -7] }) };
        pin.marker.setLngLat([lon, lat]).addTo(map);
      }
      pin.marker.setLngLat([lon, lat]); pin.ids = ids;
      pin.b.classList.toggle('many', !one); pin.b.classList.toggle('about', !!one && !g.list[0].at.exact);
      next.set(key, pin);
    }
    for (const p of pins.values()) p.marker.remove();
    pins = next; light();
  }
  const light = () => { for (const p of pins.values()) { for (const el of [p.b, p.holder]) { el.classList.toggle('on', p.ids.includes(picked)); el.classList.toggle('hot', p.ids.includes(hot)); } } };
  // A tag with several homes: come closer, or list them if they stand on one spot.
  function spread(list) {
    const lats = list.map((i) => i.at.lat), lons = list.map((i) => i.at.lon), box = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
    if (box[2] - box[0] < 2e-4 && box[3] - box[1] < 2e-4) onPick(list.map((i) => i.h.id)); else { last = null; map.fitBounds(box, { padding: 90, maxZoom: 17, animate: !calm() }); }
  }
  const view = () => { arrange(); const b = map.getBounds(); onView(homes.filter((h) => { const p = pointOf(h); return p && b.contains([p.lon, p.lat]); }).map((h) => h.id)); };
  map.on('moveend', view); map.on('zoom', arrange); map.on('click', () => onPick([]));
  return {
    map, ready, lost, close, districts,
    show(list) { homes = list; view(); },
    pick(id) { picked = id; arrange(); },
    hot(id) { hot = id; light(); },
    fit(box, maxZoom = 14) { last = [box, maxZoom]; map.fitBounds(box, { padding, maxZoom, animate: !calm(), pitch: 0, bearing: 0 }); },
    /** Low over the roofs, looking at one home. */
    dive(h) { last = null; const p = pointOf(h); map[calm() ? 'jumpTo' : 'flyTo']({ center: [p.lon, p.lat], zoom: p.exact ? 16.6 : 14, pitch: p.exact ? 58 : 30, bearing: p.exact ? 24 : 0, duration: 2600 }); },
    goto(h, zoom = 13) { last = null; const p = pointOf(h); map[calm() ? 'jumpTo' : 'easeTo']({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), zoom), duration: 700 }); },
  };
}

/** One point an owner puts on the map: tap, drag, or Enter in the middle. */
export function pointMap(el, { at, center, zoom, onPlace }) {
  const { map, ready, lost, close, districts } = open(el, { center: at ? [at[1], at[0]] : [center.lon, center.lat], zoom: at ? 15.5 : zoom, cooperativeGestures: true });
  const pin = document.createElement('div'); pin.className = 'point'; pin.innerHTML = '<svg viewBox="0 0 32 42" aria-hidden="true"><path d="M16 41S30 26.500 30 15.500A14 14 0 002 15.500C2 26.500 16 41 16 41z"/><path class="roof" d="M9.500 16L16 10.500l6.500 5.500M11.500 15v6.500h9V15"/></svg>';
  const marker = new gl.Marker({ element: pin, anchor: 'bottom', draggable: true });
  const put = (p) => { marker.setLngLat(p).addTo(map); pin.classList.remove('drop'); void pin.offsetWidth; pin.classList.add('drop'); };
  const told = (p) => { const l = marker.getLngLat(); onPlace([Math.round(l.lat * 1e5) / 1e5, Math.round(l.lng * 1e5) / 1e5]); return p; };
  if (at) put([at[1], at[0]]);
  marker.on('dragend', told);
  map.on('click', (e) => { put(e.lngLat); told(); });
  map.getCanvas().addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); put(map.getCenter()); told(); } });
  return {
    map, ready, lost, close, districts,
    move(c, z) { map[calm() ? 'jumpTo' : 'flyTo']({ center: [c.lon, c.lat], zoom: z, duration: 1400 }); },
    place(p) { if (p) { put([p[1], p[0]]); map[calm() ? 'jumpTo' : 'flyTo']({ center: [p[1], p[0]], zoom: Math.max(map.getZoom(), 15.5), duration: 1200 }); } else marker.remove(); },
  };
}
