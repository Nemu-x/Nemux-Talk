# Releasing

For maintainers.

## Two kinds of release

| | Alpha and beta (`-alpha.N`, `-beta.N`) | Stable, and everything for the App Store |
| --- | --- | --- |
| All automated checks | required | required |
| [Security review](security/review-0.1.0-beta.1.md) that names every changed sensitive file | required | required |
| Approval of the owner | in the review, for the sensitive changes | the same, and again in GitHub before publishing |
| Tests by people on real devices | after the release | before, written down in `docs/testing/acceptance-<version>.md`, nothing open |
| Signed | no | required |
| Published as | pre-release | release |

[`check-release.mjs`](../scripts/check-release.mjs) enforces this for every tag. It cannot know whether a person has really read or tried something. An approval or a tick is written down only after the owner has given it. A tool or an agent never does that on its own.

## A release

1. Set the same version in `package.json`, `package-lock.json` and `apps/nextcloud-app/appinfo/info.xml`.
2. Rename "Unreleased" in `CHANGELOG.md` to the version and the date.
3. Write `docs/security/review-<version>.md`: what changed, which test proves it, what was found, what remains, and what the owner has to decide. Ask for the approval.
4. Merge to `main`, and wait until every workflow is green.
5. Tag: `git tag v0.1.0-beta.1 && git push origin v0.1.0-beta.1`

The workflow [Release](../.github/workflows/release.yml) repeats all checks for the tag. It publishes only the archive that was tested, compared byte for byte:

| File | Content |
| --- | --- |
| `nemux_talk.tar.gz` | The Nextcloud app |
| `nemux-talk-web.tar.gz` | Static files |
| `nemux-talk.spdx.json` | Software bill of materials |
| `INSTALL-UPDATE-ROLLBACK.md` | The steps, also at the end of the release notes |
| `SHA256SUMS` | Checksums |
| `ghcr.io/nemu-x/nemux-talk` | Image for amd64 and arm64, with SBOM and provenance |

Afterwards it downloads the release again, checks sums and origin, and updates, removes and installs it on a temporary server. **Alpha** means that important things have only been seen in CI. **Beta** means that messages, calls and notifications have worked on a real server with real devices, and that the rest is about finish and breadth. There is no `1.0.0` before the list in the [roadmap](../ROADMAP.md) is done.

## Nextcloud App Store

**The certificate has been requested, and nothing has been published so far.** Each step here is a decision of the owner of the project.

### Once: the certificate

Create the key on your own computer and keep a copy in a safe place. It cannot be replaced easily.

```sh
openssl req -nodes -newkey rsa:4096 -keyout nemux_talk.key -out nemux_talk.csr -subj "/CN=nemux_talk"
```

Open a pull request with `nemux_talk.csr` at [nextcloud/app-certificate-requests](https://github.com/nextcloud/app-certificate-requests). Never send the `.key` file to anyone. When the certificate arrives, register the app id at [apps.nextcloud.com](https://apps.nextcloud.com/developer/apps/new).

### Once: the secrets

Store them in the GitHub **environment** `app-store`, not as secrets of the repository. This environment only runs after a reviewer has agreed.

| Secret | Content |
| --- | --- |
| `APP_PRIVATE_KEY` | Content of `nemux_talk.key` |
| `APP_CERTIFICATE` | Content of `nemux_talk.crt` |
| `APPSTORE_TOKEN` | Token from the account page of the App Store |

Then set the repository variable `SIGN_RELEASES` to `true`. From now on releases wait for an approval and contain `appinfo/signature.json`.

### For every version

Start the workflow [App Store](../.github/workflows/app-store.yml) by hand with the tag, and approve it. It downloads the published archive, signs it and offers it to the store.
