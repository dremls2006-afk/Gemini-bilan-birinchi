interface ParsedWav {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  pcmData: Uint8Array;
}

export function extractWavPcm(buffer: ArrayBuffer): ParsedWav {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  if (bytes.length < 44) {
    throw new Error('Invalid WAV audio buffer.');
  }

  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Audio response is not a valid WAV file.');
  }

  let offset = 12;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let pcmData: Uint8Array | null = null;

  while (offset + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = Math.min(dataStart + chunkSize, bytes.length);

    if (chunkId === 'fmt ' && chunkSize >= 16 && dataStart + 16 <= bytes.length) {
      numChannels = view.getUint16(dataStart + 2, true);
      sampleRate = view.getUint32(dataStart + 4, true);
      bitsPerSample = view.getUint16(dataStart + 14, true);
    } else if (chunkId === 'data') {
      pcmData = bytes.slice(dataStart, dataEnd);
      break;
    }

    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  if (!pcmData) {
    pcmData = bytes.slice(44);
  }

  return { sampleRate, numChannels, bitsPerSample, pcmData };
}

export function mergeWavBuffers(buffers: ArrayBuffer[], gapMs = 800): Blob {
  if (buffers.length === 0) {
    throw new Error('No audio buffers to combine.');
  }

  const parsedClips = buffers.map(extractWavPcm);
  const { sampleRate, numChannels, bitsPerSample } = parsedClips[0];
  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const blockAlign = numChannels * bytesPerSample;
  const gapFrames = Math.max(0, Math.floor((sampleRate * gapMs) / 1000));
  const gapBytesLength = gapFrames * blockAlign;

  let totalPcmBytes = 0;
  for (let i = 0; i < parsedClips.length; i += 1) {
    totalPcmBytes += parsedClips[i].pcmData.length;
    if (i < parsedClips.length - 1) {
      totalPcmBytes += gapBytesLength;
    }
  }

  const totalSize = 44 + totalPcmBytes;
  const output = new ArrayBuffer(totalSize);
  const view = new DataView(output);
  const outBytes = new Uint8Array(output);

  const writeAscii = (pos: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      outBytes[pos + i] = text.charCodeAt(i);
    }
  };

  // Standard 44-byte RIFF WAV header
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + totalPcmBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // ByteRate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, totalPcmBytes, true);

  let writeOffset = 44;
  for (let i = 0; i < parsedClips.length; i += 1) {
    const clip = parsedClips[i];
    outBytes.set(clip.pcmData, writeOffset);
    writeOffset += clip.pcmData.length;
    if (i < parsedClips.length - 1 && gapBytesLength > 0) {
      // ArrayBuffer is zero-initialized, so advancing writeOffset inserts clean silence
      writeOffset += gapBytesLength;
    }
  }

  return new Blob([output], { type: 'audio/wav' });
}
