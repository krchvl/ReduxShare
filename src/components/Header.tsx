import type { UpdateState } from "../types";

interface HeaderProps {
  updateState: UpdateState;
}

export function Header({ updateState }: HeaderProps) {
  return (
    <header className="app-header" aria-label="ReduxShare">
      <div className="app-title">ReduxShare</div>
      <div className="beta-badge">{updateState.currentVersion}</div>
    </header>
  );
}
