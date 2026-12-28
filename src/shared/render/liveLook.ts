/** Keep one lighting object so materials can read it without a React render. */
export function createLiveLook<T extends object>(evaluate: (hours: number) => T, initial: number) {
  const liveLook = evaluate(initial)
  const setLiveLook = (hours: number): void => {
    Object.assign(liveLook, evaluate(hours))
  }
  return { liveLook, setLiveLook }
}
