# Releasing

For maintainers.

## A release

1. Set the same version in `package.json`, `package-lock.json` and `apps/nextcloud-app/appinfo/info.xml`.
2. Rename "Unreleased" in `CHANGELOG.md` to the version and the date.
3. Merge to `main`, and wait until every workflow is green.
4. Tag: `git tag v0.1.0-alpha.2 && git push origin v0.1.0-alpha.2`

The workflow [Release](../.github/workflows/release.yml) repeats all checks for the tag. Only then it publishes:

| File | Content |
| --- | --- |
| `nemux_talk.tar.gz` | The Nextcloud app |
| `nemux-talk-web.tar.gz` | Static files |
| `nemux-talk.spdx.json` | Software bill of materials |
| `SHA256SUMS` | Checksums |
| `ghcr.io/nemu-x/nemux-talk` | Image for amd64 and arm64, with SBOM and provenance |

Versions with a suffix such as `-alpha.1` become pre-releases. There is no `1.0.0` before the list in the [roadmap](../ROADMAP.md) is done.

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
