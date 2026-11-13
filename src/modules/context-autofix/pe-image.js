'use strict';

/**
 * Windows PE32+ (x86_64) 可执行镜像解析器与二进制工具函数
 */

const crypto = require('crypto');

function sha256Buf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function findInRange(buf, needle, start = 0, end) {
  if (start < 0) start = 0;
  if (end === undefined || end > buf.length) end = buf.length;
  if (start >= end) return -1;
  const rel = buf.subarray(start, end).indexOf(needle);
  return rel === -1 ? -1 : start + rel;
}

function uint32LE(val) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(val >>> 0, 0);
  return b;
}

function int32LE(val) {
  const b = Buffer.alloc(4);
  b.writeInt32LE(val | 0, 0);
  return b;
}

class BinaryImage {
  constructor(data) {
    this.data = data;
    this.fmt = null;
    this.arch = null;
    this.segments = [];
    this._parse();
  }

  _parse() {
    const d = this.data;
    if (d.length < 0x40 || !d.subarray(0, 2).equals(Buffer.from('MZ'))) {
      throw new Error('不支持的二进制格式（需要 Windows PE32+）');
    }
    this.fmt = 'PE';
    const eLfanew = d.readUInt32LE(0x3c);
    if (eLfanew + 24 > d.length || !d.subarray(eLfanew, eLfanew + 4).equals(Buffer.from([0x50, 0x45, 0x00, 0x00]))) {
      throw new Error('无效的 PE 文件头');
    }
    const machine = d.readUInt16LE(eLfanew + 4);
    const numSections = d.readUInt16LE(eLfanew + 6);
    const optHdrSize = d.readUInt16LE(eLfanew + 20);
    if (machine === 0x8664) {
      this.arch = 'x86_64';
    } else {
      throw new Error(`不支持的 PE 架构: 0x${machine.toString(16)}（仅支持 x86_64）`);
    }

    const optOff = eLfanew + 24;
    const magic = d.readUInt16LE(optOff);
    if (magic !== 0x20b) {
      throw new Error(`非 PE32+ (0x20b) 镜像: 0x${magic.toString(16)}`);
    }
    const imageBase = d.readBigUInt64LE(optOff + 24);
    const secOff = optOff + optHdrSize;
    for (let i = 0; i < numSections; i++) {
      const base = secOff + i * 40;
      if (base + 40 > d.length) break;
      let nameRaw = d.subarray(base, base + 8);
      const zeroIdx = nameRaw.indexOf(0);
      if (zeroIdx !== -1) nameRaw = nameRaw.subarray(0, zeroIdx);
      const name = nameRaw.toString('ascii');
      const vsize = d.readUInt32LE(base + 8);
      const rva = d.readUInt32LE(base + 12);
      const rawSize = d.readUInt32LE(base + 16);
      const rawPtr = d.readUInt32LE(base + 20);
      const chars = d.readUInt32LE(base + 36);
      const isExec = Boolean(chars & 0x20000000) || name === '.text';
      this.segments.push({
        name,
        va: imageBase + BigInt(rva),
        vsize: BigInt(Math.max(vsize, rawSize)),
        rawPtr,
        rawSize,
        isExec,
      });
    }
  }

  vaToFile(va) {
    for (const seg of this.segments) {
      const end = seg.va + BigInt(seg.rawSize);
      if (va >= seg.va && va < end) {
        return seg.rawPtr + Number(va - seg.va);
      }
    }
    throw new Error(`虚拟地址 0x${va.toString(16)} 未映射到文件范围`);
  }
}

module.exports = {
  sha256Buf,
  findInRange,
  uint32LE,
  int32LE,
  BinaryImage,
};
