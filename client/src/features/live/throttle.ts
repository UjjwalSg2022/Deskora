/** Runs at once, and then at most once in each `ms`. The last call always counts. */
export function throttle(run: () => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let again = false;
  const wait = () => {
    timer = setTimeout(() => {
      timer = undefined;
      if (!again) return;
      again = false;
      run();
      wait();
    }, ms);
  };
  return {
    call: () => {
      if (timer !== undefined) {
        again = true;
        return;
      }
      run();
      wait();
    },
    cancel: () => {
      clearTimeout(timer);
      timer = undefined;
      again = false;
    },
  };
}
