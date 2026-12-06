import { useId } from 'react';

export default function AliviaLogo({ markOnly = false }: { markOnly?: boolean }) {
  const id = useId().replaceAll(':', '');
  const viewBox = markOnly ? '170 150 915 970' : '76 266 1308 552';
  return (
    <svg
      className={`alivia-logo ${markOnly ? 'alivia-mark' : ''}`}
      viewBox={viewBox}
      role="img"
      aria-label="Alivía"
    >
      <defs>
        <filter
          id={`logo-filter-${id}`}
          colorInterpolationFilters="sRGB"
          x="0"
          y="0"
          width="100%"
          height="100%"
        >
          <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  -2 -2 -2 0 5" />
        </filter>
        <mask
          id={`logo-mask-${id}`}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="1448"
          height="1254"
        >
          <image
            href={`/brand/${markOnly ? 'alivia-mark' : 'alivia-horizontal'}.webp`}
            width={markOnly ? 1254 : 1448}
            height={markOnly ? 1254 : 1086}
            filter={`url(#logo-filter-${id})`}
          />
        </mask>
      </defs>
      <rect width="1448" height="1254" fill="currentColor" mask={`url(#logo-mask-${id})`} />
    </svg>
  );
}
