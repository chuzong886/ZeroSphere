import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const folder = new URL('../assets/', import.meta.url);
const assets = JSON.parse(await readFile(new URL('manifest.json', folder), 'utf8'));
assert(assets.length > 0, 'Manifest is empty');
assert.equal(new Set(assets.map((asset) => asset.id)).size, assets.length, 'Duplicate asset IDs');
for (const asset of assets) {
  assert.match(asset.file, /^[a-z0-9-]+\.glb$/);
  const raw = await readFile(new URL(asset.file, folder));
  assert.equal(raw.toString('ascii', 0, 4), 'glTF');
  assert.equal(raw.readUInt32LE(4), 2);
  assert.equal(raw.readUInt32LE(8), raw.length);
  const jsonLength = raw.readUInt32LE(12);
  assert.equal(raw.toString('ascii', 16, 20), 'JSON');
  const model = JSON.parse(raw.toString('utf8', 20, 20 + jsonLength));
  const bin = 20 + jsonLength;
  assert.equal(raw.toString('ascii', bin + 4, bin + 8), 'BIN\0');
  const binLength = raw.readUInt32LE(bin);
  assert.equal(bin + 8 + binLength, raw.length);
  assert(model.bufferViews.every((view) => (view.byteOffset ?? 0) + view.byteLength <= binLength));
  assert(model.nodes.some((node) => node.name === asset.subjectNode && node.mesh != null));
  assert(model.nodes.some((node) => node.name === 'Starfield_Dome' && node.mesh != null));
  assert(model.cameras?.length);
  assert(model.images?.every((image) => image.bufferView != null && !image.uri));
  assert(model.extensionsUsed.includes('KHR_materials_transmission'));
  if (asset.animation) {
    const animation = model.animations.find((entry) => entry.name === asset.animation.clip);
    assert(animation, 'Missing named animation');
    const rotation = animation.channels.find((channel) => channel.target.path === 'rotation');
    assert.equal(model.nodes[rotation.target.node].name, 'Planet_Ring_Spin_Pivot');
    const time = model.accessors[animation.samplers[rotation.sampler].input];
    assert(Math.abs(time.max[0] - time.min[0] - asset.animation.durationSeconds) < 0.001);
  } else {
    assert(!model.animations?.length);
  }
  console.log(`OK ${asset.id} ${asset.file} ${raw.length} bytes`);
}
