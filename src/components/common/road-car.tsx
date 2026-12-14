import { cn } from '@/shared/utils/cn';

/**
 * Decorative "car driving along a road" strip. Pure CSS animation (no JS, no images): the car
 * crosses the strip, wheels spin and the body bobs. Honours prefers-reduced-motion (car parks),
 * mirrors for right-to-left languages, and is hidden from assistive technology.
 * Styles: .road-scene in src/styles/globals.css.
 */
export function RoadCar({
  tone = 'onLight',
  className,
}: {
  /** onDark: sits on the navy hero; onLight: sits on a normal page background. */
  tone?: 'onDark' | 'onLight';
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      data-testid="road-car"
      data-tone={tone}
      className={cn('road-scene', className)}
    >
      <div className="road-scene__car">
        <svg viewBox="0 0 120 44" width="120" height="44" focusable="false">
          <g className="road-car__body">
            <path
              className="road-car__shell"
              d="M4 30V25Q4 22 8 21L30 18L42 8H80L94 18L112 21Q116 22 116 26V30Q116 32 114 32H6Q4 32 4 30Z"
            />
            <path className="road-car__glass" d="M44 11H61V18H35L44 11Z" />
            <path className="road-car__glass" d="M65 11H79L89 18H65Z" />
            <path className="road-car__stripe" d="M6 25H114" />
            <circle className="road-car__light" cx="112" cy="24" r="2.4" />
            <rect className="road-car__tail" x="4" y="22" width="3" height="4" rx="1" />
          </g>
          {[30, 90].map((cx) => (
            <g key={cx}>
              <circle className="road-car__tyre" cx={cx} cy="32" r="7.5" />
              <g className="road-car__wheel">
                <circle className="road-car__hub" cx={cx} cy="32" r="3.4" />
                <path
                  className="road-car__spoke"
                  d={`M${cx - 3.4} 32H${cx + 3.4}M${cx} 28.6V35.4`}
                />
              </g>
            </g>
          ))}
        </svg>
      </div>
      <div className="road-scene__road" />
    </div>
  );
}
