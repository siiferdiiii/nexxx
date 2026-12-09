import { useTheme } from './ThemeContext.jsx';

export default function BrandLogo({
  size = 36,
  label = 'Nexora',
  badge = null,
  showText = true,
}) {
  const { theme } = useTheme();
  const src = theme === 'dark' ? '/logo-light.png' : '/logo.png';

  return (
    <span className="nx-brand">
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        fetchPriority="high"
        style={{
          width: `${size}px`,
          height: `${size}px`,
          objectFit: 'contain',
          flexShrink: 0,
          display: 'block',
        }}
      />
      {showText && <span>{label}</span>}
      {badge && showText && (
        <span className={`tag ${badge.tone || 'tag-neutral'} mono`} style={{ fontSize: '11px', padding: '2px 7px' }}>
          {badge.text}
        </span>
      )}
    </span>
  );
}
