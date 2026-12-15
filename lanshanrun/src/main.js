(function () {
  'use strict';

  const L = window.L;
  const F = window.LanshanFormats;
  const $ = (id) => document.getElementById(id);

  /* --------------------------- 初始状态 --------------------------- */
  const now = new Date();
  const pad = (v) => String(v).padStart(2, '0');
  $('activityDate').value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  $('activityTime').value = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

  const state = { points: [], closed: false, sport: 'running' };


  /* WGS-84（GPS 标准）与 GCJ-02（高德底图）互转。 */
  const PI = Math.PI;
  const A = 6378245.0;
  const E = 0.00669342162296594323;
  function outOfChina(lat, lng) {
    return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
  }
  function transformLat(x, y) {
    let v = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    v += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
    v += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3;
    v += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3;
    return v;
  }
  function transformLng(x, y) {
    let v = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    v += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
    v += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3;
    v += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3;
    return v;
  }
  function wgsToGcj(lat, lng) {
    if (outOfChina(lat, lng)) return [lat, lng];
    const dLat0 = transformLat(lng - 105, lat - 35);
    const dLng0 = transformLng(lng - 105, lat - 35);
    const radLat = lat / 180 * PI;
    let magic = Math.sin(radLat);
    magic = 1 - E * magic * magic;
    const sqrtMagic = Math.sqrt(magic);
    const dLat = (dLat0 * 180) / ((A * (1 - E)) / (magic * sqrtMagic) * PI);
    const dLng = (dLng0 * 180) / (A / sqrtMagic * Math.cos(radLat) * PI);
    return [lat + dLat, lng + dLng];
  }
  function gcjToWgs(lat, lng) {
    if (outOfChina(lat, lng)) return [lat, lng];
    let wLat = lat;
    let wLng = lng;
    for (let i = 0; i < 6; i++) {
      const [gLat, gLng] = wgsToGcj(wLat, wLng);
      wLat += lat - gLat;
      wLng += lng - gLng;
    }
    return [wLat, wLng];
  }

  // 编辑、统计和导出都存 WGS-84。只在与底图交互时转换，切图不改路线。
  const OSM_CREDIT = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  const sources = {
    street: {
      title: '中文详图', gcj: true, max: 18, credit: '© 高德地图',
      url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scl=1&style=8&x={x}&y={y}&z={z}',
    },
    satellite: {
      title: '卫星影像', gcj: true, max: 18, credit: '© 高德地图',
      url: 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
    },
    osm: {
      title: 'OpenStreetMap', gcj: false, max: 19, credit: OSM_CREDIT,
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    },
  };
  const places = [
    {
      id: 'wenyuan', name: '文缘体育场', address: '苏州工业园区 · 清宁路北侧 · 文星公寓西侧',
      // 高德中文图标注为“文缘公寓体育场”。位置取卫星图中的球场中心。
      point: gcjToWgs(31.27814, 120.73818), source: 'satellite', zoom: 18,
      aliases: ['文缘公寓体育场','文缘足球场','文缘田径场','文缘运动场','文缘操场','文缘跑道','文缘公寓足球场','文星公寓体育场'],
    },
    {
      id: 'wenxing', name: '文星人才公寓', address: '苏州工业园区 · 林泉街',
      point: [31.27968, 120.73752], zoom: 17, aliases: ['文星公寓'],
    },
    {
      id: 'zhongqiao', name: '上海中侨职业技术大学', address: '上海市金山区 · 漕廊公路 3888 号',
      point: [30.800993, 121.301856], zoom: 16, aliases: ['中侨大学','上海中侨大学','中侨职业技术大学','上海中侨职业技术学院'],
    },
  ];
  const stadium = places[0];
  const initial = location.hash === '#wenyuan' ? stadium : places[2];
  let layer = initial.source || 'street';
  const project = ([lat, lng]) => sources[layer].gcj ? wgsToGcj(lat, lng) : [lat, lng];
  const unproject = ({lat, lng}) => sources[layer].gcj ? gcjToWgs(lat, lng) : [lat, lng];
  const map = L.map('map', { zoomControl: false, minZoom: 2, maxZoom: 20 });
  const zoomFor = place => place === stadium && (map.getSize().y < 510 || map.getSize().x < 360) ? 17 : place.zoom;
  map.setView(project(initial.point), zoomFor(initial));
  L.control.zoom({ position: 'bottomright', zoomInTitle: '放大', zoomOutTitle: '缩小' }).addTo(map);
  const lines = L.layerGroup().addTo(map);
  const pins = L.layerGroup().addTo(map);
  const labels = L.layerGroup().addTo(map);
  let selected = initial === stadium ? stadium : null;
  let tiles;
  let tileTimer;
  let latestStats;

  function showLabels() {
    labels.clearLayers();
    if (map.getZoom() >= 15 && map.getBounds().contains(project(stadium.point))) {
      // 图标放在球场中央，不拦截绘制跑道的点击。
      L.marker(project(stadium.point), {
        interactive: false, keyboard: false,
        icon: L.divIcon({
          className: layer === 'satellite' ? 'venue-tag' : 'venue-tag venue-pin',
          html: '文缘体育场', iconSize: [78, 24],
          iconAnchor: layer === 'satellite' ? [39, 12] : [39, 36],
        }),
      }).addTo(labels);
    }
    if (selected && selected !== stadium) {
      L.circleMarker(project(selected.point), {
        radius: 7, weight: 3, color: '#fff', fillColor: '#246bc2', fillOpacity: 1, interactive: false,
      }).addTo(labels);
    }
    $('mapHint').hidden = !!selected || !!state.points.length;
  }
  map.on('moveend', showLabels);

  function setLayer(key, destination, zoom) {
    const center = destination || unproject(map.getCenter().wrap());
    map.stop();
    if (tiles) tiles.remove();
    layer = key;
    const source = sources[key];
    map.setView(project(center), zoom ?? map.getZoom(), { animate: false });
    document.querySelectorAll('[data-layer]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.layer === key));
    });
    clearTimeout(tileTimer);
    const alert = $('tileStatus');
    alert.hidden = true;
    const current = L.tileLayer(source.url, {
      subdomains: '1234', maxNativeZoom: source.max, maxZoom: 20, keepBuffer: 1,
      attribution: source.credit, referrerPolicy: 'strict-origin-when-cross-origin',
    });
    tiles = current;
    let loaded = 0;
    let failed = 0;
    const warn = () => {
      if (current !== tiles || loaded) return;
      alert.textContent = source.title + '加载较慢或不可用，请切换底图';
      alert.hidden = false;
    };
    current.on('loading', () => {
      loaded = failed = 0;
      clearTimeout(tileTimer);
      tileTimer = setTimeout(warn, 9500);
    });
    current.on('tileload', () => { loaded++; alert.hidden = true; });
    current.on('tileerror', () => { failed++; });
    current.on('load', () => {
      clearTimeout(tileTimer);
      if (failed && !loaded) warn();
    });
    current.addTo(map);
    renderMap(latestStats);
    showLabels();
  }
  document.querySelectorAll('[data-layer]').forEach(btn => {
    btn.onclick = () => {
      if (btn.dataset.layer !== layer) setLayer(btn.dataset.layer);
    };
  });
  $('mapLabel').textContent = initial.name;
  setLayer(layer, initial.point, zoomFor(initial));


  const note = (text) => {
    $('notice').textContent = text;
  };

  function duration(totalSeconds) {
    const s = Math.max(0, Math.round(totalSeconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
  }

  const paceClock = seconds => `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
  const paceText = seconds => paceClock(seconds) + ' /km';
  function paceRangeText({ pace, slowPace }) {
    return pace === slowPace ? paceText(pace) : paceClock(pace) + '–' + paceText(slowPace);
  }
  // 配速单位为秒/公里。仅在单次导出或生成预览时抽取，包含两个端点。
  function pickPace({ pace, slowPace }) {
    return pace === slowPace ? pace : pace + Math.floor(Math.random() * (slowPace - pace + 1));
  }
  const elapsedAt = (meters, pace) => Math.round(meters / (1000 / pace));

  const dateString = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const timeString = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const weekAgo = new Date(now);
  weekAgo.setDate(now.getDate() - 6);
  $('fromDate').value = dateString(weekAgo);
  $('toDate').value = dateString(now);
  const B = window.LanshanBatch;
  let plan = null;
  let busy = false;

  function invalidatePlan() {
    if (!plan && !$('batchStatus').textContent) return;
    const hadPlan = !!plan;
    plan = null;
    $('preview').hidden = true;
    $('batchList').replaceChildren();
    $('previewBtn').textContent = '生成随机预览';
    $('batchStatus').textContent = hadPlan ? '设置已变更，请重新生成预览' : '';
  }

  function settings() {
    const pace = Number($('paceMin').value) * 60 + Number($('paceSec').value);
    const slowPace = Number($('paceEndMin').value) * 60 + Number($('paceEndSec').value);
    const targetKm = $('distance').value === '' ? null : Number($('distance').value);
    const inputs = [...document.querySelectorAll('.form-grid input')];
    const invalid = inputs.find(el => !el.validity.valid || (el.id !== 'distance' && !el.value));
    if (invalid) {
      if (invalid.id.startsWith('pace')) throw new Error('配速请输入 1–59 分和 0–59 秒的整数');
      if (invalid.id === 'distance') throw new Error('距离请填 0.1–500 千米，最多三位小数，或留空');
      throw new Error(invalid.parentElement.textContent.trim() + ' 请输入 ' + invalid.min + '–' + invalid.max + ' 的整数');
    }
    if (pace > slowPace) throw new Error('配速范围填反了，请把每公里用时较短的填在左侧');
    return {
      points: state.points.slice(),
      closed: state.closed, sport: state.sport, pace, slowPace, targetKm,
      weight: Number($('weight').value), heartRate: Number($('heartRate').value),
      cadence: Number($('cadence').value), altitude: Number($('altitude').value),
    };
  }

  const kmText = meters => (meters / 1000).toFixed(3).replace(/(\.\d\d)0$/, '$1');
  const lapText = laps => laps < 0.001 ? '< 0.001' : String(Number(laps.toFixed(3)));

  function draw() {
    invalidatePlan();
    $('exportStatus').textContent = '';
    let config, error;
    try { config = settings(); } catch (e) { error = e.message; }
    const stats = config && F.measure(config);
    const n = state.points.length;
    const valid = stats && !stats.error;
    $('totalKm').textContent = valid ? kmText(stats.total) : '0.00';
    const minTime = valid ? elapsedAt(stats.total, config.pace) : 0;
    const maxTime = valid ? elapsedAt(stats.total, config.slowPace) : 0;
    $('duration').textContent = minTime === maxTime ? duration(minTime) : duration(minTime) + ' – ' + duration(maxTime);
    $('paceLabel').textContent = config ? paceRangeText(config) : '—';
    const paceError = error?.startsWith('配速');
    $('paceHint').classList.toggle('error', !!paceError);
    $('paceHint').textContent = paceError ? error : config && config.pace === config.slowPace
      ? '当前为固定配速。修改任意一端可恢复随机。'
      : '每条活动随机选一个配速，两端相同则固定。';
    $('lapLength').textContent = valid ? `每圈 ${kmText(stats.length)} km` : '留空按路线长度计算';
    $('lapsValue').textContent = valid ? `约 ${lapText(stats.laps)} 圈` : '— 圈';
    $('pointCount').textContent = `${n} 个点`;
    $('undoBtn').disabled = $('clearBtn').disabled = $('fitBtn').disabled = !n;
    $('reverseBtn').disabled = n < 2;
    $('closeBtn').disabled = n < 3;
    $('closeBtn').textContent = state.closed ? '取消闭合' : '◯ 闭合';
    $('closeBtn').setAttribute('aria-pressed', String(state.closed));
    if (error) note(error);
    else if (n < 2) note(n ? '再添加一个点即可生成轨迹' : '点击地图添加路线点');
    else if (!valid) note(stats.error);
    else {
      const auto = stats.autoClosed ? ' · 已自动连接回起点' : '';
      note(`${kmText(stats.total)} km · 约 ${lapText(stats.laps)} 圈${auto}`);
    }
    renderMap(stats);
  }

  function renderMap(stats) {
    latestStats = stats;
    $('mapHint').hidden = !!selected || !!state.points.length;
    lines.clearLayers();
    pins.clearLayers();
    const displayed = state.points.map(project);
    const path = state.closed ? [...displayed, displayed[0]] : displayed;
    const line = { color: '#704797', weight: 5, lineCap: 'round', lineJoin: 'round', interactive: false };
    if (path.length > 1) {
      L.polyline(path, { ...line, color: '#fff7ed', weight: 9 }).addTo(lines);
      L.polyline(path, line).addTo(lines);
    }
    if (stats?.autoClosed && path.length > 2) {
      L.polyline([path[path.length - 1], path[0]], { ...line, color: '#ad507d', weight: 4, dashArray: '6 6' }).addTo(lines);
    }
    displayed.forEach((p, i) => {
      L.circleMarker(p, {
        radius: i === 0 || i === state.points.length - 1 ? 7 : 5,
        color: '#fff7ed', weight: 3, fillColor: i === 0 ? '#ad507d' : line.color,
        fillOpacity: 1, bubblingMouseEvents: false,
      }).bindTooltip(i === 0 ? '起点' : `点 ${i + 1}`).addTo(pins);
    });
  }

  map.on('click', (e) => {
    dismissResults();
    state.points.push(unproject(e.latlng.wrap()));
    state.closed = false;
    draw();
  });
  $('undoBtn').onclick = () => { state.points.pop(); state.closed = false; draw(); };
  $('reverseBtn').onclick = () => { state.points.reverse(); draw(); };
  $('closeBtn').onclick = () => { state.closed = !state.closed; draw(); };
  $('clearBtn').onclick = () => {
    state.points = [];
    state.closed = false;
    $('distance').value = '';
    draw();
  };
  document.querySelector('.form-grid').addEventListener('input', draw);
  for (const field of [$('paceSec'), $('paceEndSec')]) {
    field.onblur = () => {
      if (field.validity.valid) field.value = pad(Number(field.value));
    };
  }
  $('batchFields').addEventListener('input', invalidatePlan);
  $('batchFields').addEventListener('change', invalidatePlan);
  document.querySelectorAll('.sport').forEach(button => {
    button.onclick = () => {
      document.querySelectorAll('.sport').forEach(x => x.classList.toggle('active', x === button));
      state.sport = button.dataset.sport;
      draw();
    };
  });


  /* 地点搜索。场馆别名和坐标在本机解析，其他查询只在用户提交后请求 Photon。 */
  const searchBox = $('searchInput');
  const results = $('searchResults');
  const cache = new Map();
  let pending;
  function dismissResults() {
    pending?.abort();
    pending = null;
    results.hidden = true;
    results.replaceChildren();
    searchBox.setAttribute('aria-expanded', 'false');
    $('searchBtn').removeAttribute('aria-busy');
  }

  function locatePlace(place) {
    dismissResults();
    selected = place;
    const zoom = zoomFor(place);
    if (place.source && place.source !== layer) setLayer(place.source, place.point, zoom);
    else map.setView(project(place.point), zoom, { animate: false });
    $('mapLabel').textContent = place.name;
    showLabels();
    note(place === stadium ? '已定位文缘体育场 · 沿蓝色跑道点选即可绘制' : '已定位到' + place.name);
    searchBox.blur();
    if (matchMedia('(max-width:700px)').matches) $('map').scrollIntoView({ block: 'start' });
  }

  function showResults(items, online) {
    if (!items.length) return;
    for (const place of items) {
      const button = document.createElement('button');
      const label = document.createElement('strong');
      const sub = document.createElement('small');
      label.textContent = place.name;
      sub.textContent = place.address;
      button.append(label, sub);
      button.onclick = () => locatePlace(place);
      results.append(button);
    }
    if (online) {
      const credit = document.createElement('small');
      credit.innerHTML = 'Photon · ' + OSM_CREDIT;
      results.append(credit);
    }
    results.hidden = false;
    searchBox.setAttribute('aria-expanded', 'true');
    note('请选择地点，核对所在城市后再绘制');
  }

  function localMatches(q) {
    const compact = q.replace(/\s+/g, '');
    const keyword = compact.replace(/^(江苏省?)?(苏州市?|上海市?)(工业园区|苏州工业园区|独墅湖|金山区)?/, '');
    if (keyword.length < 2) return [];
    const items = places.filter(place => {
      if (compact.includes('苏州') && place.id === 'zhongqiao') return false;
      if (compact.includes('上海') && place.id !== 'zhongqiao') return false;
      return [place.name, ...place.aliases].some(alias => alias.includes(keyword));
    });
    if (items.length === 1 && items[0].id === 'wenxing') items.push(stadium);
    return items;
  }

  async function search() {
    dismissResults();
    const q = searchBox.value.trim();
    if (!q) { searchBox.focus(); note('请输入地名或经纬度'); return; }
    const coords = q.match(/^(?:(WGS-?84|GCJ-?02)\s*[:：]?\s*)?(-?\d+\.?\d*)[,，\s]+(-?\d+\.?\d*)$/i);
    if (coords) {
      let lat = Number(coords[2]), lng = Number(coords[3]);
      if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) [lat, lng] = [lng, lat];
      if (Math.abs(lat) > 85.05113 || Math.abs(lng) > 180) { note('坐标超出地图范围，请核对纬度和经度'); return; }
      const gcj = /^gcj/i.test(coords[1]);
      locatePlace({ point: gcj ? gcjToWgs(lat, lng) : [lat, lng], name: gcj ? '高德坐标' : 'GPS 坐标', zoom: 18 });
      return;
    }
    const local = localMatches(q);
    if (local.length === 1) { locatePlace(local[0]); return; }
    if (local.length > 1) { showResults(local, false); return; }
    if (cache.has(q)) { showResults(cache.get(q), true); return; }
    const controller = new AbortController();
    pending = controller;
    const timer = setTimeout(() => controller.abort(), 10000);
    $('searchBtn').setAttribute('aria-busy', 'true');
    note('正在搜索地点…');
    try {
      const url = new URL('https://photon.komoot.io/api/');
      url.searchParams.set('q', q);
      url.searchParams.set('limit', '6');
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (pending !== controller) return;
      const items = [];
      for (const {properties: p, geometry} of data.features) {
        const [lng, lat] = geometry.coordinates;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const name = p.name || p.street || q;
        const parts = [p.country, p.state, p.county, p.city, p.district, p.street, p.housenumber];
        const address = [...new Set(parts.filter(x => x && x !== name))].join(' · ');
        items.push({ name, address, point: [lat, lng], zoom: ({country:5,state:8,city:12,district:14,street:16})[p.type] || 17 });
      }
      if (!items.length) { note('没有匹配地点，试试简称或输入 GPS 纬度、经度'); return; }
      if (cache.size >= 40) cache.delete(cache.keys().next().value);
      cache.set(q, items);
      showResults(items, true);
    } catch {
      if (pending === controller) note('海外搜索暂时不可用，可输入 GPS 纬度、经度或在地图上点选');
    } finally {
      clearTimeout(timer);
      if (pending === controller) {
        pending = null;
        $('searchBtn').removeAttribute('aria-busy');
      }
    }
  }
  $('searchBtn').onclick = search;
  window.addEventListener('hashchange', () => {
    if (location.hash === '#wenyuan') locatePlace(stadium);
  });
  searchBox.oninput = () => {
    if (pending || !results.hidden) note('按回车或点击箭头搜索');
    dismissResults();
  };
  searchBox.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') search();
    if (e.key === 'ArrowDown' && !results.hidden) { e.preventDefault(); results.querySelector('button').focus(); }
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (!results.hidden || pending)) {
      dismissResults();
      searchBox.focus();
      note('已取消搜索');
    }
  });
  $('locateBtn').onclick = () => map.locate({ setView: false, timeout: 10000, enableHighAccuracy: true });
  map.on('locationfound', e => locatePlace({ point: [e.latlng.lat, e.latlng.lng], name: '当前位置', zoom: 17 }));
  map.on('locationerror', () => note('无法获取位置，请检查浏览器定位权限'));
  $('fitBtn').onclick = () => {
    if (state.points.length) map.fitBounds(L.latLngBounds(state.points.map(project)), { padding: [42, 76], maxZoom: 19 });
  };


  /* ----------------------------- 文件导出 ----------------------------- */
  function save(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  let fitSdkPromise;
  function getFitSdk() {
    if (!fitSdkPromise) {
      fitSdkPromise = (async () => {
        try {
          return await import(new URL('./assets/fitsdk.js', location.href).href);
        } catch (localError) {
          try {
            return await import('https://cdn.jsdelivr.net/npm/@garmin/fitsdk@21.222.0/+esm');
          } catch (firstError) {
            try {
              return await import('https://esm.sh/@garmin/fitsdk@21.222.0?bundle');
            } catch (secondError) {
              throw new Error(
                'Garmin FIT 编码器加载失败，请检查网络后重试（' +
                  (secondError.message || firstError.message || localError.message || '加载失败') +
                  '）'
              );
            }
          }
        }
      })().catch(error => { fitSdkPromise = null; throw error; });
    }
    return fitSdkPromise;
  }

  // 文件名避开时间和配速中的冒号、斜杠，适用于 Windows 和 ZIP。
  const filePace = seconds => `${Math.floor(seconds / 60)}分${pad(seconds % 60)}秒`;
  function activityFileName(start, ext, pace) {
    return `lanshan-run-${dateString(start)}-${timeString(start).replace(':','')}-配速${filePace(pace)}.${ext}`;
  }

  function archiveFileName(rows, format) {
    let fastest = rows[0].pace, slowest = fastest;
    for (const { pace } of rows) {
      fastest = Math.min(fastest, pace);
      slowest = Math.max(slowest, pace);
    }
    const range = fastest === slowest ? filePace(fastest) : filePace(fastest) + '至' + filePace(slowest);
    return `lanshan-run-${dateString(rows[0].start)}-${rows.length}-${format}-配速${range}.zip`;
  }

  function build(config, { start, pace }) {
    const activity = F.buildActivity({ ...config, start, pace });
    const check = F.validateActivity(activity);
    if (!check.ok) throw new Error('运动数据自检未通过：' + check.issues[0]);
    return activity;
  }

  const types = { gpx: 'application/gpx+xml', tcx: 'application/vnd.garmin.tcx+xml', fit: 'application/octet-stream' };
  async function encode(activity, format) {
    if (format === 'gpx') return F.toGpx(activity);
    if (format === 'tcx') return F.toTcx(activity);
    if (activity.start.getTime() < Date.UTC(1989, 11, 31) || activity.end.getTime() >= Date.UTC(1989, 11, 31) + 0xffffffff * 1000) {
      throw new Error('活动时间超出 FIT 支持的日期范围');
    }
    const sdk = await getFitSdk();
    return F.toFitActivity(activity, sdk).bytes;
  }

  document.querySelectorAll('.export-card').forEach(button => {
    const format = button.dataset.format;
    button.onclick = async () => {
      const status = $('exportStatus');
      button.disabled = true;
      status.textContent = '正在生成…';
      try {
        if (!$('activityDate').value || !$('activityTime').value) throw new Error('请填写单次活动日期和时间');
        const start = new Date($('activityDate').value + 'T' + $('activityTime').value);
        const config = settings();
        const activity = build(config, { start, pace: pickPace(config) });
        const bytes = await encode(activity, format);
        save(activityFileName(start, format, activity.pace), bytes, types[format]);
        const future = start > new Date() ? ' · 注意开始时间在未来' : '';
        status.textContent = `已导出 ${format.toUpperCase()} · ${kmText(activity.totalDistance)} km · ${paceText(activity.pace)} · 用时 ${duration(activity.totalElapsed)} · 约 ${activity.calories} kcal${future}`;
      } catch (e) {
        status.textContent = e.message;
      } finally {
        button.disabled = false;
      }
    };
  });

  function preview() {
    invalidatePlan();
    try {
      const config = settings();
      const format = $('batchFormat').value.toLowerCase();
      const stats = F.measure(config);
      if (stats.error) throw new Error(stats.error);
      const values = ['fromDate','toDate','fromTime','toTime','batchCount'].map(id => $(id).valueAsNumber);
      const starts = B.schedule(...values);
      let latestEnd = -Infinity;
      const rows = starts.map(start => {
        const pace = pickPace(config);
        const seconds = elapsedAt(stats.total, pace);
        const overlap = start.getTime() < latestEnd;
        latestEnd = Math.max(latestEnd, start.getTime() + seconds * 1000);
        return { start, name: activityFileName(start, format, pace), pace, seconds, overlap };
      });
      const sample = build(config, rows[0]);
      const warnings = [];
      if (starts[starts.length - 1] > new Date()) warnings.push('含未来的开始时间');
      if (rows.some(r => r.overlap)) warnings.push('存在时间重叠，可重新随机或扩大范围');
      $('batchStatus').textContent = warnings.join(' · ');
      $('batchSummary').textContent = `${rows.length} 个 ${format.toUpperCase()} · ${F.SPORTS[config.sport].label} · 每次 ${kmText(sample.totalDistance)} km · ${paceRangeText(config)}`;
      const fragment = document.createDocumentFragment();
      rows.forEach(({ start, name, pace, seconds, overlap }, i) => {
        const li = document.createElement('li');
        const info = document.createElement('div');
        const title = document.createElement('strong');
        const file = document.createElement('small');
        title.textContent = dateString(start) + '  ' + timeString(start) + (overlap ? ' · 时间重叠' : '');
        const details = document.createElement('span');
        details.className = 'row-pace';
        details.textContent = paceText(pace) + ' · 用时 ' + duration(seconds);
        file.textContent = name;
        info.append(title, details, file);
        const button = document.createElement('button');
        button.textContent = '下载';
        button.className = 'soft-btn';
        button.setAttribute('aria-label', '下载 ' + name);
        button.onclick = () => downloadPlan(i);
        li.append(info, button);
        fragment.append(li);
      });
      $('batchList').replaceChildren(fragment);
      $('batchList').parentElement.scrollTop = 0;
      plan = { config, format, rows, warnings };
      $('previewBtn').textContent = '重新随机';
      $('zipBtn').textContent = `打包下载 ZIP（${rows.length} 个文件）`;
      $('preview').hidden = false;
      $('preview').scrollIntoView({ block: 'nearest' });
    } catch (e) {
      $('batchStatus').textContent = e.message;
    }
  }

  async function downloadPlan(index) {
    if (!plan || busy) return;
    const current = plan;
    const { rows, config, format, warnings } = current;
    const status = $('batchStatus');
    busy = true;
    $('previewBtn').disabled = $('zipBtn').disabled = true;
    $('batchList').inert = true;
    try {
      if (index != null) {
        const row = rows[index];
        status.textContent = '正在生成文件…';
        const data = await encode(build(config, row), format);
        if (current !== plan) return;
        save(row.name, data, types[format]);
        status.textContent = '已下载 ' + row.name;
      } else {
        const zip = new B.Zip();
        for (let i = 0; i < rows.length; i++) {
          if (current !== plan) return;
          status.textContent = `正在打包 ${i + 1} / ${rows.length}…`;
          await new Promise(resolve => setTimeout(resolve, 0));
          if (current !== plan) return;
          const row = rows[i];
          const data = await encode(build(config, row), format);
          await zip.add(row.name, data, row.start);
        }
        if (current !== plan) return;
        save(archiveFileName(rows, format), zip.finish());
        status.textContent = `已打包 ${rows.length} 个 ${format.toUpperCase()} 文件`;
      }
      if (warnings.length) status.textContent += ' · ' + warnings.join(' · ');
    } catch (e) {
      if (current === plan) status.textContent = '导出失败：' + e.message;
    } finally {
      busy = false;
      $('previewBtn').disabled = $('zipBtn').disabled = false;
      $('batchList').inert = false;
    }
  }
  $('previewBtn').onclick = preview;

  $('zipBtn').onclick = () => downloadPlan();


  $('helpBtn').onclick = () => $('helpDialog').showModal();
  $('closeHelp').onclick = () => $('helpDialog').close();
  $('gotIt').onclick = () => $('helpDialog').close();

  draw();
})();
