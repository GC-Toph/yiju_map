# 数据和第三方资源

- 地图、地名及设施数据 © OpenStreetMap contributors。原始提取来自 [Geofabrik 中国分区数据](https://download.geofabrik.de/asia/china.html)，按中心城区范围裁切、简化，建立了名称和分类索引。data/cities 下的衍生数据库以 [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。[OSM 版权与署名](https://www.openstreetmap.org/copyright)。ZIP 内含机器可读的 JSON，单页内可通过“评分说明”下载当前城市数据。
- [Leaflet](https://leafletjs.com/) 1.9.4，BSD-2-Clause，未作修改。版权声明见 vendor/leaflet/leaflet-license.txt。
- 室内照片仅作演示，来自 [Unsplash](https://unsplash.com/license)，与房源地址无关联。以下依次为 photo1.jpg 到 photo6.jpg 的图片来源。

- https://images.unsplash.com/photo-1502672260266-1c1ef2d93688
- https://images.unsplash.com/photo-1600210492486-724fe5c67fb0
- https://images.unsplash.com/photo-1600607687939-ce8a6c25118c
- https://images.unsplash.com/photo-1600210492493-0946911123ea
- https://images.unsplash.com/photo-1493809842364-78817add7ffb
- https://images.unsplash.com/photo-1560448204-e02f11c3d0e2

## 城市索引和可选在线底图

- data/places.json 从 [GeoNames](https://www.geonames.org/export/) 的 CN.zip 和 cities15000.zip 提取，筛选行政地名、聚居地和部分中文别名，重新排序与压缩。数据按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名使用。名称、坐标可能存在误差。
- 在线图层使用 [OpenFreeMap](https://openfreemap.org/)，© [OpenMapTiles](https://openmaptiles.org/)，数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。只请求视野内图块，未在项目中打包在线图块。
- vendor/vector/decoder.js 为 @mapbox/vector-tile、@mapbox/point-geometry 和 pbf 的浏览器打包版。版权与许可见 vendor/vector/LICENSE.txt。
