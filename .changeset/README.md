# Changesets

Run `pnpm changeset` with any change a release should mention, and commit the
file it writes. The release Action collects them into a "Version Packages" PR,
and merging that PR publishes the packages.

Each release's title is the bold line under its version in the changelog.
The Version Packages PR starts it as the first sentence of the biggest
change: edit it there before merging if it doesn't sum the release up.
