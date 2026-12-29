# Paris in 3D

A 3D model of central Paris that runs in the browser. Ride a bike, fly, take metro line 6 over the Seine or follow a tour, in French or English. Built with [Three.js](https://threejs.org), inspired by Roy Tan's [Singapore in 3D](https://sg3d.chazrt.com). Its siblings are [Budapest](https://github.com/gengwg/budapest3d), [Oslo](https://github.com/gengwg/oslo3d), [Geneva](https://github.com/gengwg/geneva3d), [Warsaw](https://github.com/gengwg/warsaw3d), [Fremont](https://github.com/gengwg/fremont3d), [Baoding](https://github.com/gengwg/baoding3d) and [Wangdu](https://github.com/gengwg/wangdu3d).

## Run it

There is no build step for the site. Serve the `site` folder and open it:

```sh
python3 -m http.server -d site 8000
```

## Rebuild the map

`site/city.json` is made from the files in `data/`:

```sh
node tools/build-city.mjs
```

To refresh `data/` itself, run the three `.overpassql` queries in it against an Overpass server and save the results as `osm.json`, `bld.json` and `tree.json`. Then fetch the building heights with `python3 tools/fetch-heights.py <folder>/bdtopo.json` and run `uv run --no-project --with numpy python tools/prepare-data.py <folder>`, which also downloads the terrain.

## What is real and what is not

Streets, metro viaducts, railways, the Seine, zebra crossings, parking spaces, trees and buildings are at their real positions. Most buildings have the height measured by IGN, and the ground follows its terrain model; the lowest parts of the city are drawn level with the river. A building's date decides between a Haussmann front, older plaster and a modern one. Bridges are lifted wherever the map marks one, and tunnels are left out, so the metro only shows where it runs in the open. Walls, balconies, dormers, chimneys, shop signs, people, traffic and the trees inside the woods are illustrative. Many landmarks are modelled by hand, others come from their mapped 3D shape.

## Data

- OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright)
- IGN [BD TOPO](https://geoservices.ign.fr/bdtopo) and RGE ALTI, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/)

The code is under the [MIT licence](LICENSE).
