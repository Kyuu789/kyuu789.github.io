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


  /* WGS-84（GPS 标准）与 GCJ-02（高德底图）互转。地图上按 GCJ-02 显示，导出前转回 WGS-84。 */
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

  // 默认落点：上海中侨职业技术大学（金山校区，漕廊公路3888号）。传入 WGS-84，内部转 GCJ-02 显示。
  const DEFAULT_CENTER = [30.800993, 121.301856];
  const map = L.map('map', { zoomControl: false }).setView(wgsToGcj(DEFAULT_CENTER[0], DEFAULT_CENTER[1]), 15);

  // 国内直连、免密钥的高德中文瓦片：0 = 彩色标准路网（中文路名/地名），1 = 卫星影像。
  // 地图内部统一按 GCJ-02 显示，导出前再转回 WGS-84（见下方 gcjToWgs）。
  const tiles = [
    L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}', {
      subdomains: '1234',
      maxZoom: 18,
      attribution: '© 高德地图',
    }),
    L.tileLayer('https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}', {
      subdomains: '1234',
      maxZoom: 18,
      attribution: '© 高德地图',
    }),
  ];
  let layer = 0;
  tiles[layer].addTo(map);

  const lines = L.layerGroup().addTo(map);
  const pins = L.layerGroup().addTo(map);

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

  function paceText(secondsPerKm) {
    return `${Math.floor(secondsPerKm / 60)}:${pad(Math.round(secondsPerKm % 60))} /km`;
  }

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
    const targetKm = $('distance').value === '' ? null : Number($('distance').value);
    const inputs = [...document.querySelectorAll('.form-grid input')];
    const invalid = inputs.find(el => !el.validity.valid || (el.id !== 'distance' && !el.value));
    if (invalid) {
      if (invalid.id.startsWith('pace')) throw new Error('配速请输入 1–59 分和 0–59 秒的整数');
      if (invalid.id === 'distance') throw new Error('距离请填 0.1–500 千米，最多三位小数，或留空');
      throw new Error(invalid.parentElement.textContent.trim() + ' 请输入 ' + invalid.min + '–' + invalid.max + ' 的整数');
    }
    return {
      points: state.points.map(([lat, lng]) => gcjToWgs(lat, lng)),
      closed: state.closed, sport: state.sport, pace, targetKm,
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
    $('duration').textContent = valid ? duration(stats.elapsed) : '00:00';
    $('paceLabel').textContent = config ? paceText(config.pace) : '—';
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
    lines.clearLayers();
    pins.clearLayers();
    const path = state.closed ? [...state.points, state.points[0]] : state.points;
    const line = { color: '#174d37', weight: 5, lineCap: 'round', lineJoin: 'round', interactive: false };
    if (path.length > 1) L.polyline(path, line).addTo(lines);
    if (stats?.autoClosed && path.length > 2) {
      L.polyline([path[path.length - 1], path[0]], { ...line, color: '#c36c42', weight: 3, dashArray: '6 6' }).addTo(lines);
    }
    state.points.forEach((p, i) => {
      L.circleMarker(p, {
        radius: i === 0 || i === state.points.length - 1 ? 7 : 5,
        color: 'white', weight: 3, fillColor: i === 0 ? '#c36c42' : '#174d37',
        fillOpacity: 1, bubblingMouseEvents: false,
      }).bindTooltip(i === 0 ? '起点' : `点 ${i + 1}`).addTo(pins);
    });
  }

  map.on('click', (e) => {
    state.points.push([e.latlng.lat, e.latlng.lng]);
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
  $('paceSec').onblur = () => {
    if ($('paceSec').validity.valid) $('paceSec').value = pad(Number($('paceSec').value));
  };
  $('batchFields').addEventListener('input', invalidatePlan);
  $('batchFields').addEventListener('change', invalidatePlan);
  document.querySelectorAll('.sport').forEach(button => {
    button.onclick = () => {
      document.querySelectorAll('.sport').forEach(x => x.classList.toggle('active', x === button));
      state.sport = button.dataset.sport;
      draw();
    };
  });


  /* ----------------------------- 地点搜索 ----------------------------- */
  // 免密钥的开源地理编码服务 Nominatim（OpenStreetMap，WGS-84）。服务器在海外，需能访问外网的网络环境；
  // 若超时可直接在地图上点选位置。
  async function search() {
    const q = $('searchInput').value.trim();
    if (!q) return;
    note('正在搜索地点…');
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`,
          { signal: controller.signal }
        );
        if (!response.ok) throw new Error('搜索服务暂不可用，请稍后重试');
        const list = await response.json();
        if (!list.length) throw new Error('没有找到这个地点');
        const item = list[0];
        // Nominatim 返回 WGS-84，高德底图为 GCJ-02，转换后再定位。
        const [gLat, gLng] = wgsToGcj(Number(item.lat), Number(item.lon));
        map.setView([gLat, gLng], 15);
        $('mapLabel').textContent = item.display_name.split(',').slice(0, 2).join(' · ') || q;
        note('地点已定位，点击地图绘制');
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      note(e.name === 'AbortError' ? '搜索超时（海外服务），请检查网络或在地图上直接点选' : e.message || '搜索失败，请稍后重试');
    }
  }
  $('searchBtn').onclick = search;
  $('searchInput').onkeydown = (e) => {
    if (e.key === 'Enter') search();
  };

  $('locateBtn').onclick = () => map.locate({ setView: false, maxZoom: 15 });
  map.on('locationfound', (e) => {
    const [lat, lng] = wgsToGcj(e.latlng.lat, e.latlng.lng);
    map.setView([lat, lng], 15);
    $('mapLabel').textContent = '当前位置';
    note('已定位到当前位置');
  });
  map.on('locationerror', () => note('无法获取位置，请检查浏览器定位权限'));
  $('fitBtn').onclick = () => state.points.length && map.fitBounds(L.latLngBounds(state.points).pad(0.18));
  $('layerBtn').onclick = () => {
    map.removeLayer(tiles[layer]);
    layer = 1 - layer;
    tiles[layer].addTo(map);
    const satellite = layer === 1;
    $('mapSource').textContent = satellite ? 'AMAP SAT' : 'AMAP';
    note(satellite ? '已切换到卫星图' : '已切换到高德路网');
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

  function activityFileName(start, ext) {
    return `lanshan-run-${dateString(start)}-${timeString(start).replace(':','')}.${ext}`;
  }

  function build(config, start) {
    const activity = F.buildActivity({ ...config, start });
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
        const activity = build(settings(), start);
        const bytes = await encode(activity, format);
        save(activityFileName(start, format), bytes, types[format]);
        const future = start > new Date() ? ' · 注意开始时间在未来' : '';
        status.textContent = `已导出 ${format.toUpperCase()} · ${kmText(activity.totalDistance)} km · ${duration(activity.totalElapsed)} · 约 ${activity.calories} kcal${future}`;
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
      const seconds = Math.round(stats.elapsed);
      const rows = starts.map((start, i) => ({
        start, name: activityFileName(start, format),
        overlap: i > 0 && start - starts[i - 1] < seconds * 1000,
      }));
      const sample = build(config, starts[0]);
      const warnings = [];
      if (starts[starts.length - 1] > new Date()) warnings.push('含未来的开始时间');
      if (rows.some(r => r.overlap)) warnings.push('存在时间重叠，可重新随机或扩大范围');
      $('batchStatus').textContent = warnings.join(' · ');
      $('batchSummary').textContent = `${rows.length} 个 ${format.toUpperCase()} · ${F.SPORTS[config.sport].label} · 每次 ${kmText(sample.totalDistance)} km · ${paceText(config.pace)} · ${duration(sample.totalElapsed)}`;
      const fragment = document.createDocumentFragment();
      rows.forEach(({ start, name, overlap }, i) => {
        const li = document.createElement('li');
        const info = document.createElement('div');
        const title = document.createElement('strong');
        const file = document.createElement('small');
        title.textContent = dateString(start) + '  ' + timeString(start) + (overlap ? ' · 与上次重叠' : '');
        file.textContent = name;
        info.append(title, file);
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
        const data = await encode(build(config, row.start), format);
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
          const data = await encode(build(config, row.start), format);
          await zip.add(row.name, data, row.start);
        }
        if (current !== plan) return;
        save(`lanshan-run-${dateString(rows[0].start)}-${rows.length}-${format}.zip`, zip.finish());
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
