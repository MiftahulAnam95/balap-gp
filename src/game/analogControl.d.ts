export function steeringSliderValueFromX(clientX: number, left: number, width: number): number;
export function driveSliderValueFromY(clientY: number, top: number, height: number): number;
export function stickValueFromPoint(clientX: number, clientY: number, centerX: number, centerY: number, travel: number): {
  steer: number; wheelie: number; x: number; y: number;
};
