export function assignmentReservesStock(assignment: { state: string }): boolean;
export function assignmentNeedsPreparation(assignment: {
  state: string;
  preparedAt?: string | null;
}): boolean;
