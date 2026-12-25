/** Web stand-in for @tauri-apps/api/dpi. */
class Size {
  constructor(
    public width: number,
    public height: number
  ) {}
}

class Position {
  constructor(
    public x: number,
    public y: number
  ) {}
}

export class LogicalSize extends Size {}
export class PhysicalSize extends Size {}
export class LogicalPosition extends Position {}
export class PhysicalPosition extends Position {}
