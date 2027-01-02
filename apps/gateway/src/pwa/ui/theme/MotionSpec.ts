// A motion token of the theme (motion.css) as the duration and easing an animation takes:
// "--spatial-default" is "410ms linear(…)"; under reduced motion "1ms linear"
export function motionSpec(token: string): { duration: number; easing: string } {
  // the token is written over many lines
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .replace(/\s+/g, " ")
    .trim();
  const space = value.indexOf(" ");
  const time = value.slice(0, space);
  // the bundled CSS holds it in seconds (".41s"); motion.css writes milliseconds
  let duration = Number.parseFloat(time);

  if (!time.endsWith("ms")) {
    duration *= 1000;
  }

  return {
    duration,
    easing: value.slice(space + 1),
  };
}
