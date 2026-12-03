// Which browser this build is for. Firefox has no Chrome built-in model, so that provider does not
// exist there.
let firefox = Boolean(import.meta.env.FIREFOX);

export function isFirefoxBuild(): boolean {
  return firefox;
}

/** For tests: pretend to be (or not) the Firefox build. */
export function setFirefoxBuild(value: boolean): void {
  firefox = value;
}
