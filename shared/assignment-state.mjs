export function assignmentReservesStock({ state }) {
  return state === 'RESERVADA' || state === 'SALIDA_AUTORIZADA';
}

export function assignmentNeedsPreparation(assignment) {
  return assignmentReservesStock(assignment) && !assignment.preparedAt;
}
