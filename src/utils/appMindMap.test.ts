import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCurvedEdgePath,
  getNodeConnections,
  MIND_MAP_CANVAS,
  MIND_MAP_DOMAINS,
  MIND_MAP_EDGES,
  MIND_MAP_NODES,
  nudgeLabelOutOfNodes,
} from './appMindMap';

test('all mind map nodes have unique IDs, valid domains, and fit inside canvas bounds', () => {
  const ids = new Set<string>();
  for (const node of MIND_MAP_NODES) {
    assert.equal(ids.has(node.id), false, `Duplicate node id: ${node.id}`);
    ids.add(node.id);
    assert.ok(node.domain in MIND_MAP_DOMAINS, `Unknown domain on ${node.id}`);
    assert.ok(node.x > 60 && node.x < MIND_MAP_CANVAS.width - 60, `x out of bounds: ${node.id}`);
    assert.ok(node.y > 50 && node.y < MIND_MAP_CANVAS.height - 50, `y out of bounds: ${node.id}`);
  }
  assert.ok(ids.has('projects'));
  assert.ok(ids.has('build_process'));
  assert.ok(ids.has('detailed'));
  assert.ok(ids.has('web_push'));
});

test('no two mind map nodes overlap severely', () => {
  for (let i = 0; i < MIND_MAP_NODES.length; i++) {
    for (let j = i + 1; j < MIND_MAP_NODES.length; j++) {
      const a = MIND_MAP_NODES[i];
      const b = MIND_MAP_NODES[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(dist >= 150, `Nodes ${a.id} and ${b.id} are too close (${dist.toFixed(1)}px)`);
    }
  }
});

test('all mind map edges reference existing nodes with unique IDs and no self-loops', () => {
  const nodeIds = new Set(MIND_MAP_NODES.map((n) => n.id));
  const edgeIds = new Set<string>();
  for (const edge of MIND_MAP_EDGES) {
    assert.equal(edgeIds.has(edge.id), false, `Duplicate edge id: ${edge.id}`);
    edgeIds.add(edge.id);
    assert.ok(nodeIds.has(edge.from), `Missing edge source: ${edge.from}`);
    assert.ok(nodeIds.has(edge.to), `Missing edge target: ${edge.to}`);
    assert.notEqual(edge.from, edge.to, `Self-loop on ${edge.from}`);
  }
});

test('getNodeConnections returns incoming, outgoing, and handles bidirectional edges', () => {
  const bp = getNodeConnections('build_process');
  assert.ok(bp.incoming.some((e) => e.from === 'detailed'));
  assert.ok(bp.incoming.some((e) => e.from === 'reports'));
  assert.ok(bp.outgoing.some((e) => e.to === 'island_chat'));
  assert.ok(bp.incoming.some((e) => e.to === 'island_chat' && e.bidirectional));
  assert.ok(bp.connectedNodeIds.has('build_process'));
  assert.ok(bp.connectedNodeIds.has('island_chat'));
});

test('buildCurvedEdgePath produces valid SVG quadratic curve and midpoint', () => {
  const res = buildCurvedEdgePath({ x: 100, y: 200 }, { x: 500, y: 400 }, 1);
  assert.ok(res.d.startsWith('M 100.0 200.0 Q '));
  assert.ok(res.d.endsWith('500.0 400.0'));
  assert.ok(Number.isFinite(res.midX) && Number.isFinite(res.midY));
});

test('nudgeLabelOutOfNodes shifts a label out from behind overlapping node cards', () => {
  const ai = MIND_MAP_NODES.find((n) => n.id === 'ai_gateway')!;
  const bp = MIND_MAP_NODES.find((n) => n.id === 'build_process')!;
  const midX = (ai.x + bp.x) / 2;
  const midY = (ai.y + bp.y) / 2;
  const placed = nudgeLabelOutOfNodes(midX, midY, [ai, bp], 76, 14);
  assert.ok(Math.abs(placed.y - midY) > 40, 'Expected label to shift vertically outside both cards');
  for (const n of [ai, bp]) {
    const overlapY = Math.abs(placed.y - n.y) < 42 + 14;
    assert.equal(overlapY, false, `Label should no longer overlap ${n.id}`);
  }
});
