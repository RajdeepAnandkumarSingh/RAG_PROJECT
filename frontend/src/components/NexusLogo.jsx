import React, { useId } from 'react';

/**
 * Multi-layered geometric Nexus RAG SVG emblem (viewBox="0 0 40 40"):
 * - Faceted octagonal outer frame with diagonal #6366F1 -> #06B6D4 -> #10B981 gradient stroke
 *   and dark glass fill (#0B1120).
 * - Two interlocking diagonal retrieval vectors forming a stylized "N" node lattice
 *   with 4 glowing corner nodes and a bright central core diamond (#38BDF8).
 */
export default function NexusLogo({ size = 32, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const strokeGradId = `nexus-stroke-${uid}`;
  const vectorGradId = `nexus-vector-${uid}`;
  const glowGradId = `nexus-glow-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`flex-shrink-0 ${className}`}
      aria-label="Nexus RAG Logo"
    >
      <defs>
        <linearGradient id={strokeGradId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6366F1" />
          <stop offset="52%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id={vectorGradId} x1="11" y1="11" x2="29" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A5B4FC" />
          <stop offset="50%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>
        <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Outer faceted octagon frame with dark glass fill */}
      <polygon
        points="14,3.5 26,3.5 36.5,14 36.5,26 26,36.5 14,36.5 3.5,26 3.5,14"
        fill="#0B1120"
        stroke={`url(#${strokeGradId})`}
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      {/* Subtle inner bevel */}
      <polygon
        points="15,6 25,6 34,15 34,25 25,34 15,34 6,25 6,15"
        stroke="rgba(255,255,255,0.09)"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />

      {/* Interlocking diagonal retrieval vectors forming stylized "N" node lattice */}
      <path
        d="M12.5 27.5V12.5L27.5 27.5V12.5"
        stroke={`url(#${vectorGradId})`}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Secondary cross-lattice link */}
      <path
        d="M12.5 27.5L27.5 12.5"
        stroke="rgba(56, 189, 248, 0.35)"
        strokeWidth="1.2"
        strokeDasharray="2 2.2"
        strokeLinecap="round"
      />

      {/* 4 glowing corner nodes */}
      <circle cx="12.5" cy="12.5" r="2.1" fill="#818CF8" />
      <circle cx="27.5" cy="12.5" r="2.1" fill="#38BDF8" />
      <circle cx="12.5" cy="27.5" r="2.1" fill="#38BDF8" />
      <circle cx="27.5" cy="27.5" r="2.1" fill="#34D399" />

      {/* Bright central core diamond */}
      <circle cx="20" cy="20" r="6" fill={`url(#${glowGradId})`} opacity="0.5" />
      <polygon
        points="20,16.2 23.8,20 20,23.8 16.2,20"
        fill="#38BDF8"
        stroke="#FFFFFF"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Renders workspace-specific brand emblem:
 * - Nexus Enterprise -> <NexusLogo />
 * - Amazon Support   -> Custom SVG commerce/package emblem
 * - Flipkart Support -> Custom SVG commerce/bag emblem
 * - Custom orgs      -> Sharp geometric monogram with gradient ring
 */
export function WorkspaceBrandIcon({ org, size = 28, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const slug = (org?.slug || 'nexus').toLowerCase();
  const orgId = (org?.org_id || 'org_nexus').toLowerCase();
  const name = org?.name || 'Workspace';

  if (slug === 'nexus' || orgId === 'org_nexus') {
    return <NexusLogo size={size} className={className} />;
  }

  if (slug === 'amazon' || orgId === 'org_amazon') {
    const gradId = `amz-grad-${uid}`;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`flex-shrink-0 ${className}`}
        aria-label="Amazon Support Emblem"
      >
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="32" height="32" rx="10" fill={`url(#${gradId})`} />
        <rect x="2.75" y="2.75" width="30.5" height="30.5" rx="9.25" stroke="rgba(255,255,255,0.28)" />
        <path
          d="M11 12.5L18 9L25 12.5V20.5L18 24L11 20.5V12.5Z"
          stroke="#FFFFFF"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path d="M18 16V24M11 12.5L18 16L25 12.5" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" />
        <path
          d="M10.5 26.2C14.8 28.4 21.2 28.4 25.8 25.8"
          stroke="#FEF3C7"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (slug === 'flipkart' || orgId === 'org_flipkart') {
    const gradId = `fkt-grad-${uid}`;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`flex-shrink-0 ${className}`}
        aria-label="Flipkart Support Emblem"
      >
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#0EA5E9" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="32" height="32" rx="10" fill={`url(#${gradId})`} />
        <rect x="2.75" y="2.75" width="30.5" height="30.5" rx="9.25" stroke="rgba(255,255,255,0.28)" />
        <path
          d="M10.5 13.5H25.5L24.2 26.5H11.8L10.5 13.5Z"
          stroke="#FFFFFF"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M14.5 13.5V11.5C14.5 9.6 16.1 8.5 18 8.5C19.9 8.5 21.5 9.6 21.5 11.5V13.5"
          stroke="#FFFFFF"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M18.8 16.5L16.3 20.2H18.4L17.4 23.5L20.3 19.6H18.2L18.8 16.5Z"
          fill="#FDE047"
        />
      </svg>
    );
  }

  const initial = (name.trim()[0] || slug[0] || 'O').toUpperCase();
  const customGradId = `org-grad-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`flex-shrink-0 ${className}`}
      aria-label={`${name} Emblem`}
    >
      <defs>
        <linearGradient id={customGradId} x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#533AFD" />
          <stop offset="100%" stopColor="#635BFF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="32" height="32" rx="10" fill={`url(#${customGradId})`} />
      <rect x="3" y="3" width="30" height="30" rx="9" stroke="rgba(255,255,255,0.3)" strokeWidth="1.2" />
      <text
        x="18"
        y="22.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="14"
        fontWeight="800"
        fontFamily="Inter, system-ui, sans-serif"
      >
        {initial}
      </text>
    </svg>
  );
}
