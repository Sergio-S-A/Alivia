import { useEffect, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import type { AdministrativeArea, Point } from './types';
import { administrativeGeometry } from './administrative-cache';
import { pointWithinGeometry } from '@alivia/contracts/territory-point.mjs';

export function useTerritoryCheck(area: AdministrativeArea | undefined, point: Point | null) {
  const code = area?.districtCode;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    code: string;
    attempt: number;
    geometry: FeatureCollection | null;
  }>();
  useEffect(() => {
    if (!code) return;
    let active = true;
    administrativeGeometry(area!)
      .then((geometry) => {
        if (active) setLoaded({ code, attempt, geometry });
      })
      .catch(() => {
        if (active) setLoaded({ code, attempt, geometry: null });
      });
    return () => {
      active = false;
    };
  }, [code, attempt]);
  function status() {
    if (!code || !point) return undefined;
    if (loaded?.code !== code || loaded.attempt !== attempt) return 'loading';
    const within = loaded.geometry?.features[0]
      ? pointWithinGeometry(loaded.geometry.features[0].geometry, point)
      : null;
    return within === null ? 'unavailable' : within ? 'inside' : 'outside';
  }
  return { status: status(), retry: () => setAttempt((value) => value + 1) };
}
