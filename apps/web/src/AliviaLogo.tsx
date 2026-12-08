type AliviaLogoVariant = 'horizontal' | 'vertical' | 'mark';

const ASSETS: Record<AliviaLogoVariant, { src: string; width: number; height: number }> = {
  horizontal: { src: '/brand/alivia-horizontal.webp?v=2', width: 880, height: 359 },
  vertical: { src: '/brand/alivia-vertical.webp?v=2', width: 600, height: 684 },
  mark: { src: '/brand/alivia-mark.webp?v=2', width: 512, height: 512 },
};

export default function AliviaLogo({
  markOnly = false,
  variant,
}: {
  markOnly?: boolean;
  variant?: AliviaLogoVariant;
}) {
  const resolved: AliviaLogoVariant = variant ?? (markOnly ? 'mark' : 'horizontal');
  const asset = ASSETS[resolved];
  return (
    <img
      className={`alivia-logo${resolved === 'mark' ? ' alivia-mark' : resolved === 'vertical' ? ' alivia-vertical' : ''}`}
      src={asset.src}
      width={asset.width}
      height={asset.height}
      alt="Alivía"
    />
  );
}
