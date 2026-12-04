/**
 * Atlas SkillTech University logo, redrawn as SVG (no image file needed, crisp at any size).
 * Mark: isometric cube (teal top + right face, indigo left face) with the triangular "A" on the right face
 * and a lavender floor shadow. Wordmark: ATLAS with triangular A's, SKILLTECH / UNIVERSITY below.
 */
const INDIGO = "#332F8A";
const TEAL = "#0BA3B3";
const LAVENDER = "#B6B8D8";

/** Cube geometry in a 16..198 x 50..300 box (isometric, side 95). */
function CubeShapes() {
  return (
    <>
      {/* floor shadow, behind the cube */}
      <polygon points="22,265 95,237 168,265 95,293" fill={LAVENDER} />
      {/* top + right faces (one teal piece) */}
      <polygon points="108,55 190.3,102.5 190.3,197.5 108,245 108,150 25.7,102.5" fill={TEAL} />
      {/* left face */}
      <polygon points="25.7,102.5 108,150 108,245 25.7,197.5" fill={INDIGO} />
      {/* the "A" on the right face: a triangle with a triangular counter */}
      <path
        fillRule="evenodd"
        fill={INDIGO}
        d="M149.15 131.95 L185.36 194.65 L112.94 236.45 Z M149.15 166.15 L164.79 193.23 L133.51 211.28 Z"
      />
    </>
  );
}

/** ATLAS in a 0..415 x 0..100 box; the A's are triangles with a triangular counter, like the logo. */
function AtlasWord() {
  return (
    <g fill={INDIGO}>
      <path fillRule="evenodd" d="M0 100 L45 0 L90 100 Z M30 82 L45 48.7 L60 82 Z" />
      <path d="M96 0 H178 V21 H148 V100 H126 V21 H96 Z" />
      <path d="M186 0 H208 V79 H250 V100 H186 Z" />
      <path fillRule="evenodd" d="M254 100 L299 0 L344 100 Z M284 82 L299 48.7 L314 82 Z" />
      <path
        fill="none"
        stroke={INDIGO}
        strokeWidth={21}
        d="M406 22 C400 13 391 10.5 382 10.5 C370 10.5 361 17 361 28 C361 40 371 44.5 382 48 C395 52 404 57 404 71 C404 83 395 89.5 382 89.5 C371 89.5 362 85 356 76"
      />
    </g>
  );
}

/** The cube on its own: compact header, favicon-sized places. */
export function AtlasMark({ className }: { className?: string }) {
  return (
    <svg viewBox="16 50 182 250" className={className} role="img" aria-label="Atlas SkillTech University">
      <CubeShapes />
    </svg>
  );
}

/** Full lockup: cube + ATLAS / SKILLTECH / UNIVERSITY. Text inherits the page font (Geist). */
export function AtlasLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="16 50 548 250" className={className} role="img" aria-label="Atlas SkillTech University">
      <CubeShapes />
      <g transform="translate(232 104) scale(0.79)">
        <AtlasWord />
        <g fill={TEAL} fontWeight={700} fontSize={62}>
          <text x={0} y={168} textLength={415} lengthAdjust="spacingAndGlyphs">
            SKILLTECH
          </text>
          <text x={0} y={228} textLength={415} lengthAdjust="spacingAndGlyphs">
            UNIVERSITY
          </text>
        </g>
      </g>
    </svg>
  );
}
