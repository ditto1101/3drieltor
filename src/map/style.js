// The map in the site's own colours. Data: OpenStreetMap through OpenFreeMap (free, no key), OpenMapTiles layers.
const NIGHT = '#071330', road = (class_, color, from, a, b) => ({ class_, color, from, a, b });
const wide = (a, b) => ['interpolate', ['exponential', 1.5], ['zoom'], 5, a / 8, 10, a / 2.2, 14, a, 18, b];

export function mapStyle(lang) {
  const local = { uz: ['coalesce', ['get', 'name:uz'], ['get', 'name:latin'], ['get', 'name']], ru: ['coalesce', ['get', 'name:ru'], ['get', 'name']], en: ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']] }[lang];
  const label = (id, layer, filter, size, extra = {}, paint = {}) => ({
    id, type: 'symbol', source: 'osm', 'source-layer': layer, filter, ...(extra.minzoom && { minzoom: extra.minzoom }), ...(extra.maxzoom && { maxzoom: extra.maxzoom }),
    layout: { 'text-field': local, 'text-font': [extra.bold ? 'Noto Sans Bold' : 'Noto Sans Regular'], 'text-size': size, 'text-max-width': 8, ...extra.layout },
    paint: { 'text-color': '#bccbf2', 'text-halo-color': NIGHT, 'text-halo-width': 1.4, 'text-halo-blur': 0.4, ...paint },
  });
  const isClass = (...c) => ['match', ['get', 'class'], c, true, false];
  const roads = [
    road(['service', 'track', 'path'], '#162a5a', 14, 1.1, 9), road(['minor'], '#1c3369', 12, 1.8, 17), road(['tertiary', 'secondary'], '#27458c', 9, 3, 24), road(['primary', 'trunk'], '#3258ab', 6, 4, 28), road(['motorway'], '#4a72cb', 5, 4.4, 30),
  ];
  return {
    version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    light: { anchor: 'viewport', color: '#dfe8ff', intensity: 0.32, position: [1.3, 200, 38] },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': NIGHT } },
      { id: 'living', type: 'fill', source: 'osm', 'source-layer': 'landuse', filter: isClass('residential', 'suburb', 'neighbourhood'), paint: { 'fill-color': '#0a193f' } },
      { id: 'green', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: isClass('wood', 'grass', 'farmland'), paint: { 'fill-color': '#0c2547', 'fill-opacity': 0.55 } },
      { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', paint: { 'fill-color': '#0d2f50', 'fill-opacity': 0.6 } },
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': '#12357f' } },
      { id: 'stream', type: 'line', source: 'osm', 'source-layer': 'waterway', minzoom: 8, paint: { 'line-color': '#12357f', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 16, 4] } },
      ...roads.map((r) => ({ id: `road-${r.class_[0]}`, type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: r.from, filter: ['all', isClass(...r.class_), ['!=', ['get', 'brunnel'], 'tunnel']], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': r.color, 'line-width': wide(r.a, r.b) } })),
      { id: 'rail', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 11, filter: isClass('rail', 'transit'), paint: { 'line-color': '#3f59a0', 'line-width': 1.2, 'line-dasharray': [4, 3] } },
      { id: 'border', type: 'line', source: 'osm', 'source-layer': 'boundary', filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': '#6d8fe6', 'line-opacity': ['match', ['get', 'admin_level'], 2, 0.75, 0.32], 'line-width': ['match', ['get', 'admin_level'], 2, 1.6, 1], 'line-dasharray': [3, 2] } },
      { id: 'houses-flat', type: 'fill', source: 'osm', 'source-layer': 'building', minzoom: 13, maxzoom: 15, paint: { 'fill-color': '#132c63', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, 0.9] } },
      { id: 'houses', type: 'fill-extrusion', source: 'osm', 'source-layer': 'building', minzoom: 15, paint: { 'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#17346f', 40, '#2a55ad', 120, '#4a78d8'], 'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 15, 0, 15.6, ['coalesce', ['get', 'render_height'], 6]], 'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 15, 0, 15.6, ['coalesce', ['get', 'render_min_height'], 0]], 'fill-extrusion-opacity': 0.86 } },
      label('street', 'transportation_name', isClass('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'), ['interpolate', ['linear'], ['zoom'], 13, 10.5, 17, 13.5], { minzoom: 13, layout: { 'symbol-placement': 'line', 'text-max-width': 100 } }, { 'text-color': '#93a9df' }),
      label('stop', 'poi', ['all', isClass('railway', 'bus'), ['match', ['get', 'subclass'], ['subway', 'station'], true, false]], 12, { minzoom: 13, layout: { 'text-offset': [0, 0.2] } }, { 'text-color': '#8fb0ff' }),
      label('part', 'place', isClass('suburb', 'quarter', 'neighbourhood'), ['interpolate', ['linear'], ['zoom'], 11, 10.5, 15, 14], { minzoom: 11.5 }, { 'text-color': '#93a9df' }),
      label('village', 'place', isClass('village', 'hamlet'), 11.5, { minzoom: 10.5 }, { 'text-color': '#8094c9' }),
      label('town', 'place', isClass('town'), ['interpolate', ['linear'], ['zoom'], 6, 10.5, 12, 15], { minzoom: 7 }),
      label('city', 'place', isClass('city'), ['interpolate', ['linear'], ['zoom'], 4, 11, 12, 20], { minzoom: 4, maxzoom: 14, bold: true }, { 'text-color': '#ffffff' }),
      label('country', 'place', isClass('country'), 13, { maxzoom: 6 }, { 'text-color': '#8fb0ff' }),
    ],
  };
}
