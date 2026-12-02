#!/usr/bin/env node
/** Prints the node names, morph targets and skins of a GLB (debug helper). */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2] ?? 'public/models/leemo.glb');
const nodes = doc.getRoot().listNodes();
console.log(`${nodes.length} nodes: ${nodes.map((n) => n.getName()).join(' ')}`);
for (const n of nodes) {
  const targets = n.getMesh()?.getExtras()?.targetNames;
  if (targets) console.log(`morphs ${n.getName()}: ${targets.join(', ')}`);
  const skin = n.getSkin();
  if (skin) console.log(`skin ${n.getName()}: ${skin.listJoints().map((j) => j.getName()).join(', ')}`);
}
