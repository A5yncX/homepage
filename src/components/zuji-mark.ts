/**
 * ASYNCX Chamfered Geometric Brackets for the `[AsyncX]©` Hero Lockup
 */

export function renderLeftBracketSvg(className = 'ax-bracket-svg'): string {
  return `
    <svg class="${className}" viewBox="0 0 64 160" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M30 4 H60 V20 H38 L22 36 V124 L38 140 H60 V156 H30 L6 132 V28 L30 4 Z"
        fill="currentColor"
      />
    </svg>
  `;
}

export function renderRightBracketSvg(className = 'ax-bracket-svg'): string {
  return `
    <svg class="${className}" viewBox="0 0 64 160" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M34 4 H4 V20 H26 L42 36 V124 L26 140 H4 V156 H34 L58 132 V28 L34 4 Z"
        fill="currentColor"
      />
    </svg>
  `;
}
