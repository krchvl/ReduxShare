export interface ValueSplashTrigger<T> {
  (value: T, hydrated: boolean): boolean;
}

export function createValueSplashTrigger<T>(): ValueSplashTrigger<T> {
  let baseline: T | null = null;

  return (value, hydrated) => {
    if (!hydrated) {
      return false;
    }

    const previousValue = baseline;
    baseline = value;

    return previousValue !== null && previousValue !== value;
  };
}

export type ThemeSplashTrigger = ValueSplashTrigger<string>;

export function createThemeSplashTrigger(): ThemeSplashTrigger {
  return createValueSplashTrigger<string>();
}
