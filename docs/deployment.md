# Reverse proxy and container

Most servers need only the [Nextcloud app](installation.md). This page is for serving the client as static files next to Nextcloud, without installing anything in Nextcloud.

**Limits of this way:** no notifications while Nemux Talk is closed, because they need the Nextcloud app. The branding comes from `config.json`.

The client must have the same address as Nextcloud, at its own path: `https://cloud.example.com/talk/`. An own domain such as `talk.example.com` does not work, because browsers do not send the session there. The path `/` is not possible either, since the service worker would then cover the whole server.

## Container

```sh
cd deploy/docker
cp .env.example .env
cp config.example.json config.json
docker compose up -d --wait
```

| Variable | Meaning | Default |
| --- | --- | --- |
| `NEMUX_VERSION` | Version of the image | none |
| `NEMUX_BASE_PATH` | Path, with a slash at both ends | `/talk/` |
| `NEMUX_LISTEN` | Address and port on the host | `127.0.0.1:8080` |

The container runs as user 101 with a read-only file system and without capabilities. It serves files and nothing else. It never talks to Nextcloud and holds no secrets. `/healthz` answers `200`.

Images are built for `linux/amd64` and `linux/arm64`.

## Reverse proxy

In the virtual host of Nextcloud, send the path to the container:

- Apache: [`deploy/apache/nemux-talk.conf`](../deploy/apache/nemux-talk.conf)
- Nginx: [`deploy/nginx/nemux-talk.conf`](../deploy/nginx/nemux-talk.conf)

Leave the rest of the configuration as it is. CI tests the Apache example in front of a real Nextcloud; the one for Nginx has not been tested.

## Without a container

Unpack `nemux-talk-web.tar.gz` from the release, and use [`nginx.conf.template`](../deploy/docker/nginx.conf.template) as an example for the web server. Needed are:

- every address below `/talk/app/` answers with `index.html`
- `index.html`, `worker.js`, `app.webmanifest` and `config.json` with `Cache-Control: no-cache`
- for another path: change `<base href="/talk/" />` in `index.html`

## config.json

| Key | Meaning |
| --- | --- |
| `nextcloudRoot` | Path of Nextcloud: `""` for the root, `"/cloud"` for a folder |
| `frontController` | `true` when addresses work without `/index.php` |
| `branding` | `name`, `organisation`, `primaryColor` (`#rrggbb`), `supportUrl` and `privacyUrl` (`https:` only) |

Other values are ignored. The file is public, so do not put anything secret into it.

## Update and rollback

Change `NEMUX_VERSION` and run `docker compose up -d --wait`. The rollback is the same with the old version. There is no data in the container.
