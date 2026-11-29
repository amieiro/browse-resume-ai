// The update manifest Firefox reads to update the signed add-on by itself
// (https://extensionworkshop.com/documentation/manage/updating-your-extension/). The add-on's
// manifest points at UPDATES_URL; Firefox checks it about once a day and installs a newer version
// from the release, after checking the file's SHA-256.

const REPO = 'amieiro/browse-resume-ai';

/** Where Firefox reads the list: updates.json on the main branch, served as it is. */
export const UPDATES_URL = `https://raw.githubusercontent.com/${REPO}/main/updates.json`;

/** The signed add-on's file name in each release. */
export const RELEASE_XPI = 'browse-resume-ai-firefox.xpi';

/**
 * The update list with one version: the signed .xpi attached to that version's release.
 * @param {{ id: string, version: string, sha256: string }} input
 */
export function updatesManifest({ id, version, sha256 }) {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`not a SHA-256: ${sha256}`);
  return {
    addons: {
      [id]: {
        updates: [
          {
            version,
            update_link: `https://github.com/${REPO}/releases/download/v${version}/${RELEASE_XPI}`,
            update_hash: `sha256:${sha256}`,
          },
        ],
      },
    },
  };
}
