import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { shortestRoadRoute } from '../apps/api/src/road-routing.mjs';
import { calculateRoadRoute, cachedRoadRoute } from '../apps/api/src/route-service.mjs';

test('ruteo pondera longitud, respeta sentido y excluye vías bloqueadas', () => {
  const graph = {
    nodes: ['a', 'b', 'c', 'd'].map((id, index) => ({
      id,
      position: [-5.2, -80.6 + index * 0.001],
    })),
    edges: [
      { id: 'long', from: 'a', to: 'd', distance: 1000, directed: true },
      { id: 'ab', from: 'a', to: 'b', distance: 100, directed: true },
      { id: 'bc', from: 'b', to: 'c', distance: 100, directed: true },
      { id: 'cd', from: 'c', to: 'd', distance: 100, directed: true },
    ],
  };
  assert.deepEqual(shortestRoadRoute(graph, ['a'], new Set(['d'])).edgeIds, ['ab', 'bc', 'cd']);
  assert.equal(shortestRoadRoute(graph, ['a'], new Set(['d'])).distance, 300);
  assert.equal(shortestRoadRoute(graph, ['d'], new Set(['a'])), null);
  graph.edges[2].blocked = true;
  assert.deepEqual(shortestRoadRoute(graph, ['a'], new Set(['d'])).edgeIds, ['long']);
});

test('OSRM valida geometría, convierte lon/lat, agrupa consultas y diferencia ausencia de ruta de un fallo', async (t) => {
  let calls = 0,
    lastUrl = '';
  const server = createServer((req, res) => {
    calls++;
    lastUrl = req.url;
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/none/')) {
      res.writeHead(400);
      return res.end(JSON.stringify({ code: 'NoSegment' }));
    }
    if (req.url.startsWith('/bad/'))
      return res.end(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              distance: 10,
              duration: 2,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [999, 999],
                  [1, 2],
                ],
              },
            },
          ],
        }),
      );
    res.end(
      JSON.stringify({
        code: 'Ok',
        routes: [
          {
            distance: 456,
            duration: 120,
            geometry: {
              type: 'LineString',
              coordinates: [
                [-80.63, -5.19],
                [-80.62, -5.2],
              ],
            },
            legs: [
              {
                steps: [
                  {
                    name: 'Vía sintética',
                    distance: 456,
                    duration: 120,
                    maneuver: { type: 'turn', modifier: 'right' },
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`,
    a = [-5.19, -80.63],
    b = [-5.2, -80.62];
  const routes = await Promise.all([
    calculateRoadRoute(a, b, { url: url + '/route' }),
    calculateRoadRoute(a, b, { url: url + '/route' }),
  ]);
  assert.equal(calls, 1);
  assert.match(lastUrl, /\/route\/-80.63,-5.19;-80.62,-5.2\?/);
  assert.deepEqual(routes[0].points, [a, b]);
  assert.equal(routes[0].distance, 456);
  assert.equal(routes[0].duration, 120);
  routes[0].points[0][0] = 0;
  assert.deepEqual(cachedRoadRoute(a, b, url + '/route').points[0], a);
  const none = await calculateRoadRoute(a, b, { url: url + '/none' });
  assert.equal(none.available, false);
  assert.equal(none.distance, undefined);
  await assert.rejects(calculateRoadRoute(a, b, { url: url + '/bad' }), /inválidas/);
  await assert.rejects(calculateRoadRoute([NaN, 0], b, { url: url + '/route' }), /coordenadas/);
});
