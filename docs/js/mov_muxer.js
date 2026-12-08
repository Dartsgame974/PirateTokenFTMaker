// Minimal, spec-compliant QuickTime (.mov) muxer for 32-bit RGBA PNG frames + optional 16-bit PCM ('sowt') audio.
// Premiere Pro, After Effects, DaVinci Resolve, and FFmpeg open 'png ' (depth 32) natively with full Alpha channel.

function u16(v) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v, false);
  return b;
}

function u32(v) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v >>> 0, false);
  return b;
}

function i16(v) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setInt16(0, v, false);
  return b;
}

function strBytes(s) {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}

function concatBytes(parts) {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function atom(type, ...children) {
  const body = concatBytes(children);
  return concatBytes([u32(8 + body.byteLength), strBytes(type), body]);
}

function fullAtom(type, version, flags, ...children) {
  const vf = new Uint8Array([version & 0xff, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff]);
  return atom(type, vf, ...children);
}

function identityMatrix() {
  return concatBytes([
    u32(0x00010000), u32(0), u32(0),
    u32(0), u32(0x00010000), u32(0),
    u32(0), u32(0), u32(0x40000000),
  ]);
}

function buildDinf() {
  const urlAtom = fullAtom("url ", 0, 1);
  const dref = fullAtom("dref", 0, 0, u32(1), urlAtom);
  return atom("dinf", dref);
}

function buildVideoTrack({ width, height, fps, frameSizes, frameOffsets, mvhdTimescale }) {
  const mdhdTimescale = fps * 100;
  const sampleDur = 100;
  const mdhdDur = frameSizes.length * sampleDur;
  const tkhdDur = Math.round((frameSizes.length / fps) * mvhdTimescale);

  const tkhd = fullAtom(
    "tkhd", 0, 0x0000000f,
    u32(0), u32(0), u32(1), u32(0), u32(tkhdDur),
    u32(0), u32(0), i16(0), i16(0), i16(0), i16(0),
    identityMatrix(),
    u32(width << 16), u32(height << 16)
  );

  const mdhd = fullAtom("mdhd", 0, 0, u32(0), u32(0), u32(mdhdTimescale), u32(mdhdDur), u16(0x55c4), u16(0));
  const hdlr = fullAtom("hdlr", 0, 0, strBytes("mhlr"), strBytes("vide"), u32(0), u32(0), u32(0), strBytes("\x0bVideoHandle"));
  const vmhd = fullAtom("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0));

  // 'png ' sample entry (32-bit RGBA)
  const compressorName = new Uint8Array(32);
  compressorName[0] = 3;
  compressorName[1] = 80; // P
  compressorName[2] = 78; // N
  compressorName[3] = 71; // G
  const pngEntry = atom(
    "png ",
    new Uint8Array(6), u16(1),
    u16(0), u16(0), strBytes("appl"), u32(0), u32(512),
    u16(width), u16(height),
    u32(0x00480000), u32(0x00480000),
    u32(0), u16(1),
    compressorName,
    u16(32), // depth 32 = RGBA with Alpha
    i16(-1)
  );
  const stsd = fullAtom("stsd", 0, 0, u32(1), pngEntry);
  const stts = fullAtom("stts", 0, 0, u32(1), u32(frameSizes.length), u32(sampleDur));
  const stsc = fullAtom("stsc", 0, 0, u32(1), u32(1), u32(1), u32(1));

  const szParts = [u32(0), u32(frameSizes.length)];
  for (const s of frameSizes) szParts.push(u32(s));
  const stsz = fullAtom("stsz", 0, 0, ...szParts);

  const coParts = [u32(frameOffsets.length)];
  for (const o of frameOffsets) coParts.push(u32(o));
  const stco = fullAtom("stco", 0, 0, ...coParts);

  const stbl = atom("stbl", stsd, stts, stsc, stsz, stco);
  const minf = atom("minf", vmhd, buildDinf(), stbl);
  const mdia = atom("mdia", mdhd, hdlr, minf);
  return atom("trak", tkhd, mdia);
}

function buildAudioTrack({ sampleRate, channels, numSamples, audioOffset, audioByteSize, mvhdTimescale }) {
  const tkhdDur = Math.round((numSamples / sampleRate) * mvhdTimescale);
  const tkhd = fullAtom(
    "tkhd", 0, 0x0000000f,
    u32(0), u32(0), u32(2), u32(0), u32(tkhdDur),
    u32(0), u32(0), i16(0), i16(0), u16(0x0100), i16(0),
    identityMatrix(),
    u32(0), u32(0)
  );

  const mdhd = fullAtom("mdhd", 0, 0, u32(0), u32(0), u32(sampleRate), u32(numSamples), u16(0x55c4), u16(0));
  const hdlr = fullAtom("hdlr", 0, 0, strBytes("mhlr"), strBytes("soun"), u32(0), u32(0), u32(0), strBytes("\x0bSoundHandle"));
  const smhd = fullAtom("smhd", 0, 0, u16(0), u16(0));

  const sowtEntry = atom(
    "sowt",
    new Uint8Array(6), u16(1),
    u16(0), u16(0), u32(0),
    u16(channels), u16(16), i16(0), u16(0),
    u32(sampleRate << 16)
  );
  const stsd = fullAtom("stsd", 0, 0, u32(1), sowtEntry);
  const stts = fullAtom("stts", 0, 0, u32(1), u32(numSamples), u32(1));
  const stsc = fullAtom("stsc", 0, 0, u32(1), u32(1), u32(numSamples), u32(1));
  const stsz = fullAtom("stsz", 0, 0, u32(channels * 2), u32(numSamples));
  const stco = fullAtom("stco", 0, 0, u32(1), u32(audioOffset));

  const stbl = atom("stbl", stsd, stts, stsc, stsz, stco);
  const minf = atom("minf", smhd, buildDinf(), stbl);
  const mdia = atom("mdia", mdhd, hdlr, minf);
  return atom("trak", tkhd, mdia);
}

export function muxQuickTimeMov({ width, height, fps, pngFrames, pcmAudio = null }) {
  const ftyp = atom("ftyp", strBytes("qt  "), u32(0x00000200), strBytes("qt  "));
  const mdatHeaderSize = 8;
  const baseOffset = ftyp.byteLength + mdatHeaderSize;

  let cursor = baseOffset;
  const frameSizes = [];
  const frameOffsets = [];
  for (const frame of pngFrames) {
    frameOffsets.push(cursor);
    frameSizes.push(frame.byteLength);
    cursor += frame.byteLength;
  }

  const audioOffset = cursor;
  let audioPcmBytes = null;
  if (pcmAudio && pcmAudio.pcmBytes && pcmAudio.pcmBytes.byteLength > 0) {
    audioPcmBytes = pcmAudio.pcmBytes;
    cursor += audioPcmBytes.byteLength;
  }

  const mdatTotalSize = cursor - ftyp.byteLength;
  const mdatHeader = concatBytes([u32(mdatTotalSize), strBytes("mdat")]);

  const mvhdTimescale = 600;
  const mvhdDur = Math.round((pngFrames.length / fps) * mvhdTimescale);
  const nextTrackId = audioPcmBytes ? 3 : 2;
  const mvhd = fullAtom(
    "mvhd", 0, 0,
    u32(0), u32(0), u32(mvhdTimescale), u32(mvhdDur),
    u32(0x00010000), u16(0x0100), u16(0),
    u32(0), u32(0),
    identityMatrix(),
    new Uint8Array(24),
    u32(nextTrackId)
  );

  const tracks = [
    buildVideoTrack({ width, height, fps, frameSizes, frameOffsets, mvhdTimescale }),
  ];
  if (audioPcmBytes) {
    tracks.push(
      buildAudioTrack({
        sampleRate: pcmAudio.sampleRate,
        channels: pcmAudio.channels,
        numSamples: pcmAudio.numSamples,
        audioOffset,
        audioByteSize: audioPcmBytes.byteLength,
        mvhdTimescale,
      })
    );
  }
  const moov = atom("moov", mvhd, ...tracks);

  const blobParts = [ftyp, mdatHeader, ...pngFrames];
  if (audioPcmBytes) blobParts.push(audioPcmBytes);
  blobParts.push(moov);
  return new Blob(blobParts, { type: "video/quicktime" });
}
