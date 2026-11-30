// Phase 729 — the one-time reinstall. App versions from 97000 are signed with the new
// release key (the old key was lost), so Android refuses to install them OVER an
// older app. Going from below 97000 to 97000+ therefore means: download, uninstall
// the old app, install the new one. Every later update installs over the top again.
export const REINSTALL_FROM = 97000

export function needsReinstall(installedBuild, targetCode) {
  return Number(installedBuild) < REINSTALL_FROM && Number(targetCode) >= REINSTALL_FROM
}
