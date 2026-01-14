// Build Natural Earth Land (50m) GeoJSON feature using world-atlas TopoJSON
const topojson = require('topojson-client');

let landFeature = null;
function loadLandTopo(modulePath) {
  try {
    const topo = require(modulePath);
    if (topo && topo.objects && topo.objects.land) {
      return topojson.feature(topo, topo.objects.land);
    }
  } catch (e) {
    // ignore
  }
  return null;
}

// Try 50m first, then 110m, then 10m
landFeature = loadLandTopo('world-atlas/land-50m.json')
  || loadLandTopo('world-atlas/land-110m.json')
  || loadLandTopo('world-atlas/land-10m.json');

module.exports = landFeature;