import type { AnnotationPoint, AnnotationRect } from "./types";

type PageSize = { width: number; height: number };

export function rotateInkPoint({ x, y }: AnnotationPoint, rotation: number): AnnotationPoint {
  switch ((rotation % 360 + 360) % 360) {
    case 90: return { x: 1 - y, y: x };
    case 180: return { x: 1 - x, y: 1 - y };
    case 270: return { x: y, y: 1 - x };
    default: return { x, y };
  }
}

export function inkBounds(points: AnnotationPoint[], pageSize: PageSize): AnnotationRect {
  let left = 1;
  let top = 1;
  let right = 0;
  let bottom = 0;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }

  const paddingX = 6 / pageSize.width;
  const paddingY = 6 / pageSize.height;
  const x = Math.max(0, left - paddingX);
  const y = Math.max(0, top - paddingY);
  return {
    x,
    y,
    width: Math.min(1, right + paddingX) - x,
    height: Math.min(1, bottom + paddingY) - y
  };
}

export function InkStroke({
  points,
  color,
  pageSize,
  strokeWidth,
  bounds
}: {
  points: AnnotationPoint[];
  color: string;
  pageSize: PageSize;
  strokeWidth: number;
  bounds?: AnnotationRect;
}) {
  const origin = bounds ?? { x: 0, y: 0, width: 1, height: 1 };
  const path = points.map(({ x, y }, index) => {
    const left = ((x - origin.x) * pageSize.width).toFixed(2);
    const top = ((y - origin.y) * pageSize.height).toFixed(2);
    return `${index ? "L" : "M"} ${left} ${top}`;
  }).join(" ") + (points.length === 1 ? " h 0.01" : "");

  return (
    <svg
      className="ink-stroke"
      width={origin.width * pageSize.width}
      height={origin.height * pageSize.height}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {bounds && <path className="ink-selection" d={path} strokeWidth={strokeWidth + 4} />}
      <path d={path} stroke={color} strokeWidth={strokeWidth} />
      {bounds && <path className="ink-hit" d={path} stroke="transparent" strokeWidth={Math.max(10, strokeWidth + 6)} />}
    </svg>
  );
}
