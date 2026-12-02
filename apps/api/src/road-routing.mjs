import { distance } from './geography.mjs';

// Dijkstra: road length is the cost; a short sequence of edges is not necessarily a short journey.
export function shortestRoadRoute(graph, starts, goals) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node])),
    adjacent = new Map();
  for (const edge of graph.edges) {
    if (edge.blocked || !nodes.has(edge.from) || !nodes.has(edge.to)) continue;
    const points =
      edge.points?.length > 1
        ? edge.points
        : [nodes.get(edge.from).position, nodes.get(edge.to).position];
    const length =
      Number.isFinite(edge.distance) && edge.distance >= 0
        ? edge.distance
        : points
            .slice(1)
            .reduce((total, point, index) => total + distance(points[index], point), 0);
    const add = (from, to, reverse) => {
      if (!adjacent.has(from)) adjacent.set(from, []);
      adjacent.get(from).push({ from, to, edge, reverse, length });
    };
    add(edge.from, edge.to, false);
    if (!edge.directed) add(edge.to, edge.from, true);
  }
  const costs = new Map(),
    previous = new Map(),
    heap = [];
  const push = (item) => {
    heap.push(item);
    let index = heap.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (heap[parent].cost <= item.cost) break;
      heap[index] = heap[parent];
      index = parent;
    }
    heap[index] = item;
  };
  const pop = () => {
    const first = heap[0],
      last = heap.pop();
    if (heap.length) {
      let index = 0;
      while (index * 2 + 1 < heap.length) {
        let child = index * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].cost < heap[child].cost) child++;
        if (heap[child].cost >= last.cost) break;
        heap[index] = heap[child];
        index = child;
      }
      heap[index] = last;
    }
    return first;
  };
  for (const start of starts)
    if (nodes.has(start)) {
      costs.set(start, 0);
      previous.set(start, null);
      push({ id: start, cost: 0 });
    }
  while (heap.length) {
    const current = pop();
    if (current.cost !== costs.get(current.id)) continue;
    if (goals.has(current.id)) {
      const segments = [];
      let cursor = current.id;
      while (previous.get(cursor)) {
        const step = previous.get(cursor);
        segments.unshift(step);
        cursor = step.from;
      }
      const points = segments.length
        ? segments.flatMap((step, index) => {
            const vertices = step.edge.points ?? [
              nodes.get(step.from).position,
              nodes.get(step.to).position,
            ];
            const ordered = step.reverse ? [...vertices].reverse() : vertices;
            return index ? ordered.slice(1) : ordered;
          })
        : [nodes.get(current.id).position];
      return {
        available: true,
        points,
        edgeIds: segments.map((step) => step.edge.id),
        distance: current.cost,
      };
    }
    for (const step of adjacent.get(current.id) ?? []) {
      const cost = current.cost + step.length;
      if (cost < (costs.get(step.to) ?? Infinity)) {
        costs.set(step.to, cost);
        previous.set(step.to, step);
        push({ id: step.to, cost });
      }
    }
  }
  return null;
}
