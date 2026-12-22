# Kartdata, ortlistor och typsnitt

Allt här får användas på en publik sida. Inget av det kräver att sidan anger källan.

| Fil | Innehåll | Källa | Licens |
|---|---|---|---|
| `karta/varld.json` | Länder och stora sjöar i världen | [Natural Earth](https://www.naturalearthdata.com) 1:50 milj., via [world-atlas](https://github.com/topojson/world-atlas) | Public domain (world-atlas: ISC) |
| `karta/norden.json` | Länder, Sveriges län och sjöar i Norden och norra Europa | Natural Earth 1:10 milj. | Public domain |
| `orter.json` | Socknar, tätorter och småorter i Sverige | [Wikidata](https://www.wikidata.org) | CC0 |
| `orter.json` | Större orter i världen, med svenska namn | Natural Earth, orter | Public domain |
| `../vendor/d3` | D3 7.9 | d3js.org | ISC |
| `../vendor/topojson` | topojson-client 3.1 | github.com/topojson | ISC |
| `../fonts` | IM Fell English och IM Fell English SC | Igino Marini, via Google Fonts | SIL Open Font License |

## Så skapades filerna

Kartorna är förenklade och sparade som TopoJSON med [mapshaper](https://mapshaper.org):

```
# Norden och norra Europa: ruta väst 10° V – öst 40° Ö, syd 47° N – nord 72° N
mapshaper -i ne_10m_admin_0_countries.shp -clip bbox=-10,47,40,72 -filter-fields ADM0_A3,NAME -rename-fields id=ADM0_A3,name=NAME -simplify 18% keep-shapes -rename-layers countries -o countries.json format=geojson
mapshaper -i ne_10m_admin_1_states_provinces.shp -filter "iso_a2=='SE'" -filter-fields name -simplify 18% keep-shapes -rename-layers lan -o lan.json format=geojson
mapshaper -i ne_10m_lakes.shp ne_10m_lakes_europe.shp combine-files -merge-layers force -clip bbox=-10,47,40,72 -filter-fields name -simplify 25% keep-shapes -rename-layers lakes -o lakes.json format=geojson
mapshaper -i countries.json lan.json lakes.json combine-files -o norden.json format=topojson quantization=60000

# Världen
mapshaper -i countries-50m.json -simplify 18% keep-shapes -o w-countries.json format=topojson
mapshaper -i ne_50m_lakes.shp -filter 'scalerank<=0' -filter-fields name -simplify 50% -rename-layers lakes -o w-lakes.json format=geojson
mapshaper -i w-countries.json w-lakes.json combine-files -rename-layers countries,land,lakes -o varld.json format=topojson quantization=20000
```

Ortlistan byggs med `bygg-orter.mjs` av tre Wikidata-frågor (socken i Sverige Q1523821, tätort i Sverige
Q12813115 och småort i Sverige Q14839548, med koordinater och län) och Natural Earths `ne_10m_populated_places`.
