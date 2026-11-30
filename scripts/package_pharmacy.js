const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const crypto = require('crypto');

const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'deployment-zips');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

function run(cmd) {
  execSync(cmd, { stdio: 'inherit' });
}

function copySync(src, dest) {
  if (fs.existsSync(src)) {
    fs.cpSync(src, dest, { recursive: true });
  }
}

function getHash(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
}

console.log('=== PACKAGING PHARMACY PRODUCTION BUILDS ===\n');

// 1. Pharmacy Frontend
console.log('1. Packaging pharmacy-frontend-prod.zip...');
const pharmFrontDist = path.join(rootDir, 'Pharmacy Software', 'frontend', 'dist');
if (!fs.existsSync(path.join(pharmFrontDist, 'index.html'))) {
  throw new Error('Frontend dist/index.html not found! Run npm run build in Pharmacy Software/frontend first.');
}
const pharmFrontProdZip = path.join(outDir, 'pharmacy-frontend-prod.zip');
const pharmFrontDistZip = path.join(outDir, 'pharmacy-frontend-dist.zip');
if (fs.existsSync(pharmFrontProdZip)) fs.unlinkSync(pharmFrontProdZip);
if (fs.existsSync(pharmFrontDistZip)) fs.unlinkSync(pharmFrontDistZip);

run(`powershell -NoProfile -Command "Compress-Archive -Path '${pharmFrontDist}\\*' -DestinationPath '${pharmFrontProdZip}' -Force"`);
fs.copyFileSync(pharmFrontProdZip, pharmFrontDistZip);

// 2. Pharmacy Backend
console.log('2. Packaging pharmacy-backend-prod.zip (strictly production files only)...');
const pharmBackDir = path.join(rootDir, 'Pharmacy Software', 'backend');
const pharmBackZip = path.join(outDir, 'pharmacy-backend-prod.zip');
const pharmStage = path.join(outDir, 'temp_pharm_backend');

if (fs.existsSync(pharmStage)) fs.rmSync(pharmStage, { recursive: true, force: true });
fs.mkdirSync(pharmStage, { recursive: true });

copySync(path.join(pharmBackDir, 'dist'), path.join(pharmStage, 'dist'));
copySync(path.join(pharmBackDir, 'api'), path.join(pharmStage, 'api'));
copySync(path.join(pharmBackDir, 'prisma'), path.join(pharmStage, 'prisma'));
copySync(path.join(pharmBackDir, 'package.json'), path.join(pharmStage, 'package.json'));
copySync(path.join(pharmBackDir, 'package-lock.json'), path.join(pharmStage, 'package-lock.json'));
copySync(path.join(pharmBackDir, 'app.js'), path.join(pharmStage, 'app.js'));

// Verify no secrets or dev artifacts entered staging
const forbidden = ['.env', 'node_modules', 'src', 'tests', 'tsconfig.tsbuildinfo'];
for (const item of forbidden) {
  if (fs.existsSync(path.join(pharmStage, item))) {
    fs.rmSync(pharmStage, { recursive: true, force: true });
    throw new Error(`Security violation: ${item} found in staging directory!`);
  }
}

if (fs.existsSync(pharmBackZip)) fs.unlinkSync(pharmBackZip);
run(`powershell -NoProfile -Command "Compress-Archive -Path '${pharmStage}\\*' -DestinationPath '${pharmBackZip}' -Force"`);
fs.rmSync(pharmStage, { recursive: true, force: true });

console.log('\n=== PACKAGING COMPLETE ===\n');

const frontStats = fs.statSync(pharmFrontProdZip);
const backStats = fs.statSync(pharmBackZip);

console.log(`Frontend Archive: ${pharmFrontProdZip}`);
console.log(`Size: ${(frontStats.size / 1024 / 1024).toFixed(2)} MB (${frontStats.size} bytes)`);
console.log(`SHA256: ${getHash(pharmFrontProdZip)}\n`);

console.log(`Backend Archive:  ${pharmBackZip}`);
console.log(`Size: ${(backStats.size / 1024 / 1024).toFixed(2)} MB (${backStats.size} bytes)`);
console.log(`SHA256: ${getHash(pharmBackZip)}\n`);
