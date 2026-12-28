import { LAYOUT, type CellType } from './build'

const CELL_CM = 10
const FIRST_CELL_X = -40
const FIRST_CELL_Z = -20

/** World position of a layout cell's centre. Row 0 is the back, column 0 the left. */
export function cellToWorld(row: number, col: number): { x: number; z: number } {
  return { x: FIRST_CELL_X + CELL_CM * col, z: FIRST_CELL_Z + CELL_CM * row }
}

/** Every layout cell whose type satisfies `pred`, back row first, left to right. */
export function cellsOf(
  pred: (t: CellType) => boolean,
): Array<{ row: number; col: number; type: CellType }> {
  const cells: Array<{ row: number; col: number; type: CellType }> = []
  LAYOUT.forEach((cellRow, row) => {
    cellRow.forEach((type, col) => {
      if (pred(type)) cells.push({ row, col, type })
    })
  })
  return cells
}
