// 浏览器本地生成计划和 ZIP。日期按日历日枚举，最终时间使用设备所在时区。
(function (global) {
  'use strict';
  const DAY = 86400000;

  // 稀疏洗牌。抽取很长日期区间内的少量日期无需列出每一天。
  function sample(size, count) {
    const swaps = new Map();
    return Array.from({ length: count }, (_, i) => {
      const j = i + Math.floor(Math.random() * (size - i));
      const value = swaps.get(j) ?? j;
      swaps.set(j, swaps.get(i) ?? i);
      return value;
    });
  }

  function schedule(fromDate, toDate, fromTime, toTime, count) {
    if (![fromDate, toDate, fromTime, toTime].every(Number.isFinite)) throw new Error('请完整填写批量日期和时间');
    if (toDate < fromDate) throw new Error('结束日期不能早于起始日期');
    if (toTime < fromTime) throw new Error('最晚开始时间不能早于最早开始时间');
    if (!Number.isInteger(count) || count < 1) throw new Error('导出次数请填写正整数');
    const days = (toDate - fromDate) / DAY + 1;
    const minutes = (toTime - fromTime) / 60000 + 1;
    if (count > days * minutes) throw new Error('可用的开始时间只有 ' + days * minutes + ' 个，请扩大范围或减少次数');
    if (count > 65535) throw new Error('单个 ZIP 最多包含 65535 个文件，请分批导出');
    const result = [];
    const selected = sample(days, Math.min(days, count));
    selected.forEach((offset, i) => {
      const date = new Date(fromDate + offset * DAY);
      const n = Math.floor(count / days) + Number(i < count % days);
      for (const minute of sample(minutes, n)) {
        const value = fromTime / 60000 + minute;
        const start = new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, value);
        if (start.getHours() * 60 + start.getMinutes() !== value) throw new Error('所选时间遇到夏令时跳转，请调整时间范围');
        result.push(start);
      }
    });
    return result.sort((a, b) => a - b);
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let c = index;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    return c;
  });

  function crc32(data) {
    let c = 0xffffffff;
    for (const b of data) c = (c >>> 8) ^ crcTable[(c ^ b) & 255];
    return (c ^ 0xffffffff) >>> 0;
  }

  // ZIP32 逐个文件压缩，旧版浏览器不支持原始 DEFLATE 时使用 ZIP 存储模式。
  class Zip {
    constructor() {
      this.entries = [];
      this.directory = [];
      this.size = 0;
      this.dirSize = 0;
    }

    async add(filename, data, date) {
      const encoder = new TextEncoder();
      const name = encoder.encode(filename);
      const bytes = typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data);
      let payload = bytes;
      let method = 0;
      let compressor;
      try {
        compressor = new CompressionStream('deflate-raw');
      } catch { /* 存储模式 */ }
      if (compressor) {
        const stream = new Blob([bytes]).stream().pipeThrough(compressor);
        payload = await new Response(stream).blob();
        method = 8;
      }
      const length = method ? payload.size : payload.length;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x800, true);
      local.setUint16(8, method, true);
      local.setUint16(10, (date.getHours() << 11) | (date.getMinutes() << 5), true);
      const year = Math.min(2107, Math.max(1980, date.getFullYear()));
      local.setUint16(12, ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(), true);
      local.setUint32(14, crc32(bytes), true);
      local.setUint32(18, length, true);
      local.setUint32(22, bytes.length, true);
      local.setUint16(26, name.length, true);
      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4), 6);
      central.setUint32(42, this.size, true);
      this.entries.push(local, name, payload);
      this.directory.push(central, name);
      this.size += 30 + name.length + length;
      this.dirSize += 46 + name.length;
      if (this.size + this.dirSize + 22 > 0xffffffff) throw new Error('ZIP 超过 4 GB，请减少次数后分批下载');
    }

    finish() {
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true);
      end.setUint16(8, this.directory.length / 2, true);
      end.setUint16(10, this.directory.length / 2, true);
      end.setUint32(12, this.dirSize, true);
      end.setUint32(16, this.size, true);
      return new Blob([...this.entries, ...this.directory, end], { type: 'application/zip' });
    }
  }
  global.LanshanBatch = { schedule, Zip };
})(globalThis);
