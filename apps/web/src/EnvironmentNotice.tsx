import { createContext, useContext, type ReactNode } from 'react';

const TrainingContext = createContext(false);
export const showPracticeLabel = import.meta.env.VITE_SHOW_PRACTICE_LABEL === 'true';

export function EnvironmentProvider({
  training,
  children,
}: {
  training: boolean;
  children: ReactNode;
}) {
  return <TrainingContext.Provider value={training}>{children}</TrainingContext.Provider>;
}

export default function EnvironmentNotice({ map = false }: { map?: boolean }) {
  const training = useContext(TrainingContext);
  return training && showPracticeLabel ? (
    <span
      className={map ? 'map-training-badge' : 'environment-tag'}
      title="Caso práctico con personas y operaciones ficticias"
    >
      Práctica
    </span>
  ) : null;
}
