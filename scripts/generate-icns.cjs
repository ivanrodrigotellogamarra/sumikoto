const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const srcPng = path.join(projectRoot, 'public', 'assets', 'sumikoto_icon.png');
const outIcns = path.join(projectRoot, 'public', 'assets', 'sumikoto.icns');

if (!fs.existsSync(srcPng)) {
  console.error('No se encontró public/assets/sumikoto_icon.png');
  process.exit(1);
}

const pngBuf = fs.readFileSync(srcPng);
const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
if (pngBuf.length < 24 || !pngBuf.subarray(0, 8).equals(pngMagic)) {
  console.error('El archivo sumikoto_icon.png no es un PNG válido.');
  process.exit(1);
}

const width = pngBuf.readUInt32BE(16);
const height = pngBuf.readUInt32BE(20);
if (width !== 512 || height !== 512) {
  console.warn(`Aviso: se esperaba 512x512 para ic09, encontrado ${width}x${height}`);
}

// Contenedor Apple ICNS: cabecera ('icns' + tamaño total uint32be) + entrada ('ic09' + tamaño entrada uint32be + PNG)
const chunkType = Buffer.from('ic09', 'ascii');
const chunkSize = 8 + pngBuf.length;
const totalSize = 8 + chunkSize;

const out = Buffer.alloc(totalSize);
out.write('icns', 0, 4, 'ascii');
out.writeUInt32BE(totalSize, 4);
chunkType.copy(out, 8);
out.writeUInt32BE(chunkSize, 12);
pngBuf.copy(out, 16);

fs.writeFileSync(outIcns, out);
console.log(
  `ICNS creado: ${outIcns} (${width}x${height} -> ${out.length} bytes, magic=${out.toString('ascii', 0, 4)}, chunk=${out.toString('ascii', 8, 12)})`,
);
